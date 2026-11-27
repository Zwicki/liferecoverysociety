import {
  assertBoolean,
  assertEnum,
  assertInt,
  assertNonEmptyString,
  assertOptionalString,
  assertOrgId,
  assertRecord,
  ValidationError,
} from '../../src/shared/board/validate';
import type { GovernanceSettings, SensitiveTermEntry } from '../../src/shared/board/types';
import { requireBoardAuth, requireSignedIn, memberDocId, OFFICERS, CHAIR_OR_ADMIN } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { defaultOrganization, governanceOf } from '../lib/board/common';
import { boardDoc, newAuditFields, runBoardTransaction, serialize, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, forbidden, getAction, getClientMeta, json, readJson } from '../lib/board/http';
import { applyRoleSync, readRoleSync } from '../lib/board/roleSync';

function parseGovernancePatch(raw: unknown): Partial<GovernanceSettings> {
  const g = assertRecord(raw, 'governance');
  const out: Partial<GovernanceSettings> = {};
  if (g.quorumRule !== undefined) {
    const q = assertRecord(g.quorumRule, 'governance.quorumRule');
    const type = assertEnum(q.type, 'quorumRule.type', ['majority_of_seated', 'percent_of_seated', 'fixed_number'] as const);
    out.quorumRule = type === 'majority_of_seated' ? { type } : { type, value: assertInt(q.value, 'quorumRule.value', 1, 100) };
  }
  if (g.motionPassRule !== undefined) {
    out.motionPassRule = assertEnum(g.motionPassRule, 'motionPassRule', [
      'majority_of_present_voting',
      'majority_of_votes_cast',
      'two_thirds_of_present_voting',
    ] as const);
  }
  const bools = [
    'recusedCountTowardQuorum',
    'abstentionsCountAsPresent',
    'allowElectronicInMeetingVoting',
    'allowRemoteAttendance',
    'allowBetweenMeetingVoting',
    'betweenMeetingRequiresUnanimousWrittenConsent',
    'showRunningTally',
    'secondRequiredByDefault',
    'publishRequiresMotion',
  ] as const;
  for (const k of bools) if (g[k] !== undefined) (out as Record<string, unknown>)[k] = assertBoolean(g[k], k);
  const ints: Array<[keyof GovernanceSettings, number, number]> = [
    ['minutesReviewWindowDays', 1, 60],
    ['policyReviewCadenceMonths', 1, 60],
    ['writtenConsentWindowDays', 1, 60],
    ['audioRetentionDaysAfterApproval', 0, 3650],
  ];
  for (const [k, min, max] of ints) if (g[k] !== undefined) (out as Record<string, unknown>)[k] = assertInt(g[k], k, min, max);
  if (g.legalReviewStatus !== undefined) out.legalReviewStatus = assertEnum(g.legalReviewStatus, 'legalReviewStatus', ['pending', 'approved'] as const);
  if (g.legalReviewNotes !== undefined) out.legalReviewNotes = assertOptionalString(g.legalReviewNotes, 'legalReviewNotes', 4000) || '';
  if (g.allowProxyVoting === true) throw new ValidationError('Proxy voting is not supported.');
  return out;
}

function parseTerm(raw: unknown): SensitiveTermEntry {
  const r = assertRecord(raw, 'term');
  const term = assertNonEmptyString(r.term, 'term', 100);
  const replacement = assertOptionalString(r.replacement, 'replacement', 40) || '[REDACTED-NAME]';
  return { term, replacement, caseSensitive: r.caseSensitive === true };
}

export default boardHandler(async (req, { ip }) => {
  const action = getAction(req);
  const meta = await getClientMeta(req, ip);

  // ---- Super-admin bootstrap (idempotent) ----
  if (req.method === 'POST' && action === 'bootstrap') {
    const body = await readJson(req);
    const orgId = assertOrgId(body.organizationId);
    const name = assertNonEmptyString(body.name ?? 'Life Recovery Society', 'name');
    const legalName = assertNonEmptyString(body.legalName ?? name, 'legalName');
    const signed = await requireSignedIn(req);
    if (!signed.isSuperAdmin) throw forbidden('Only the ecosystem super admin can set up a board organization.');

    const result = await runBoardTransaction(async (tx) => {
      const orgRef = boardDoc('lrs_board_organizations', orgId);
      const memberRef = boardDoc('lrs_board_members', memberDocId(orgId, signed.uid));
      const termsRef = boardDoc('lrs_board_sensitive_terms', orgId);
      const audit = await openAudit(tx, orgId, { uid: signed.uid, email: signed.email, actorRole: 'super_admin', ...meta });
      const [orgSnap, memberSnap, termsSnap] = await Promise.all([tx.get(orgRef), tx.get(memberRef), tx.get(termsRef)]);
      const sync = await readRoleSync(tx, signed.uid, { orgId, role: 'admin' });

      let createdOrg = false;
      let createdMember = false;
      if (!orgSnap.exists) {
        const org = { ...newAuditFields(orgId, signed.uid), ...defaultOrganization(orgId, name, legalName) };
        tx.create(orgRef, org);
        await audit.log({ action: 'org.bootstrap', targetCollection: 'lrs_board_organizations', targetId: orgId, summary: `Board organization "${name}" created.`, after: org });
        createdOrg = true;
      }
      if (!termsSnap.exists) tx.create(termsRef, { ...newAuditFields(orgId, signed.uid), terms: [] });
      if (!memberSnap.exists || memberSnap.get('status') !== 'active' || memberSnap.get('role') !== 'admin') {
        const member = {
          ...newAuditFields(orgId, signed.uid),
          uid: signed.uid,
          email: signed.email,
          displayName: signed.name,
          role: 'admin',
          officerTitle: 'Founder / Executive Director',
          isVotingMember: true,
          status: 'active',
          activatedAt: Timestamp.now(),
          notificationPrefs: { email: true },
        };
        tx.set(memberRef, member);
        await audit.log({ action: 'member.bootstrap_admin', targetCollection: 'lrs_board_members', targetId: memberRef.id, summary: `${signed.email} set as board admin.`, after: member });
        createdMember = true;
      }
      applyRoleSync(tx, signed.uid, sync);
      audit.flush();
      return { createdOrg, createdMember };
    });
    return json(req, result);
  }

  // ---- Read sensitive terms (officers only) ----
  if (req.method === 'GET' && action === 'sensitive-terms') {
    const orgId = new URL(req.url).searchParams.get('organizationId');
    const ctx = await requireBoardAuth(req, orgId, { roles: OFFICERS });
    const snap = await boardDoc('lrs_board_sensitive_terms', ctx.organizationId).get();
    return json(req, { terms: (snap.exists ? snap.get('terms') : []) || [] });
  }

  const body = await readJson(req);

  // ---- Update governance / AI / transcription settings ----
  if (req.method === 'PATCH' && action === 'settings') {
    const ctx = await requireBoardAuth(req, body.organizationId, { roles: CHAIR_OR_ADMIN, requireVerifiedEmail: true });
    const govPatch = body.governance !== undefined ? parseGovernancePatch(body.governance) : {};
    const result = await runBoardTransaction(async (tx) => {
      const ref = boardDoc('lrs_board_organizations', ctx.organizationId);
      const audit = await openAudit(tx, ctx.organizationId, actorFromContext(ctx, meta));
      const snap = await tx.get(ref);
      if (!snap.exists) throw badRequest('Organization not set up.');
      const before = snap.data()!;
      const update: Record<string, unknown> = { ...touchFields(ctx.uid) };
      if (Object.keys(govPatch).length) update.governance = { ...governanceOf(before as never), ...govPatch };
      if (body.name !== undefined) update.name = assertNonEmptyString(body.name, 'name');
      if (body.legalName !== undefined) update.legalName = assertNonEmptyString(body.legalName, 'legalName');
      if (body.ein !== undefined) update.ein = assertOptionalString(body.ein, 'ein', 20) || '';
      if (body.aiEnabled !== undefined) update['ai'] = { ...(before.ai || {}), enabled: assertBoolean(body.aiEnabled, 'aiEnabled') };
      if (body.transcriptionEnabled !== undefined)
        update['transcription'] = { ...(before.transcription || {}), enabled: assertBoolean(body.transcriptionEnabled, 'transcriptionEnabled') };
      tx.update(ref, update);
      await audit.log({
        action: 'org.settings.update',
        targetCollection: 'lrs_board_organizations',
        targetId: ctx.organizationId,
        summary: `Settings updated: ${Object.keys(update).filter((k) => !['updatedAt', 'updatedBy'].includes(k)).join(', ')}`,
        before,
        after: { ...before, ...update },
      });
      audit.flush();
      return { ...before, ...update };
    });
    return json(req, serialize({ governance: governanceOf(result as never) }));
  }

  // ---- Manage sensitive terms (officers) ----
  if (req.method === 'PATCH' && action === 'sensitive-terms') {
    const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
    const add = Array.isArray(body.add) ? body.add.map(parseTerm) : [];
    const remove = Array.isArray(body.remove) ? body.remove.map((t) => String(t).trim().toLowerCase()) : [];
    if (add.length > 200 || remove.length > 200) throw badRequest('Too many terms in one request.');
    const count = await runBoardTransaction(async (tx) => {
      const ref = boardDoc('lrs_board_sensitive_terms', ctx.organizationId);
      const audit = await openAudit(tx, ctx.organizationId, actorFromContext(ctx, meta));
      const snap = await tx.get(ref);
      let terms: SensitiveTermEntry[] = snap.exists ? (snap.get('terms') as SensitiveTermEntry[]) || [] : [];
      terms = terms.filter((t) => !remove.includes(t.term.toLowerCase()));
      for (const t of add) {
        if (!terms.some((x) => x.term.toLowerCase() === t.term.toLowerCase())) terms.push(t);
      }
      if (terms.length > 1000) throw badRequest('Sensitive terms list is limited to 1,000 entries.');
      if (snap.exists) tx.update(ref, { terms, ...touchFields(ctx.uid) });
      else tx.create(ref, { ...newAuditFields(ctx.organizationId, ctx.uid), terms });
      // Audit records counts only — never the terms themselves.
      await audit.log({
        action: 'org.sensitive_terms.update',
        targetCollection: 'lrs_board_sensitive_terms',
        targetId: ctx.organizationId,
        summary: `Sensitive terms list updated (+${add.length} / -${remove.length}; ${terms.length} total).`,
      });
      audit.flush();
      return terms.length;
    });
    return json(req, { count });
  }

  // ---- Legal hold (pauses audio deletion) ----
  if (req.method === 'PATCH' && action === 'legal-hold') {
    const ctx = await requireBoardAuth(req, body.organizationId, { roles: CHAIR_OR_ADMIN, requireVerifiedEmail: true });
    const legalHold = assertBoolean(body.legalHold, 'legalHold');
    const meetingId = assertOptionalString(body.meetingId, 'meetingId', 128);
    await runBoardTransaction(async (tx) => {
      const ref = meetingId ? boardDoc('lrs_board_meetings', meetingId) : boardDoc('lrs_board_organizations', ctx.organizationId);
      const audit = await openAudit(tx, ctx.organizationId, actorFromContext(ctx, meta));
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('organizationId') !== ctx.organizationId) throw badRequest('Not found in this organization.');
      tx.update(ref, { legalHold, ...touchFields(ctx.uid) });
      await audit.log({
        action: legalHold ? 'legal_hold.on' : 'legal_hold.off',
        targetCollection: meetingId ? 'lrs_board_meetings' : 'lrs_board_organizations',
        targetId: ref.id,
        summary: `Legal hold ${legalHold ? 'enabled' : 'released'}${meetingId ? ' for meeting' : ' organization-wide'}.`,
      });
      audit.flush();
    });
    return json(req, { legalHold });
  }

  throw badRequest('Unknown action.');
});
