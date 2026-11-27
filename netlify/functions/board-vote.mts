import { assertBoolean, assertDocId, assertNonEmptyString, assertVoteChoice } from '../../src/shared/board/validate';
import { toMillis } from '../../src/shared/board/quorum';
import type { BoardMember, BoardMotion, BoardVote } from '../../src/shared/board/types';
import type { VoteChoice } from '../../src/shared/board/constants';
import { displayName, OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, forbidden, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';

/**
 * POST /api/board-vote?action=cast   — a voting director casts/changes their own ballot (electronic or written consent)
 * POST /api/board-vote?action=record — the secretary records voice/roll-call votes on behalf of members
 */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, action === 'record' ? { roles: OFFICERS } : { allowSuperAdminWithoutMembership: false, requireVoting: true });
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;
  const motionId = assertDocId(body.motionId, 'motionId');
  const motionRef = boardDoc('lrs_board_motions', motionId);

  const loadOpenMotion = async (tx: FirebaseFirestore.Transaction) => {
    const s = await tx.get(motionRef);
    if (!s.exists || s.get('organizationId') !== orgId) throw notFound('Motion not found.');
    const m = s.data() as BoardMotion;
    if (m.status !== 'open') throw conflict('Voting on this motion is not open.');
    const closes = toMillis(m.closesAt);
    if (closes !== null && closes < Date.now()) throw conflict('The voting deadline has passed.');
    return m;
  };

  if (action === 'cast') {
    const vote = assertVoteChoice(body.vote);
    const recusalReason = vote === 'recuse' ? assertNonEmptyString(body.recusalReason, 'recusalReason', 500) : undefined;
    const conflictDescription = vote === 'recuse' ? assertNonEmptyString(body.conflictDescription ?? body.recusalReason, 'conflictDescription', 4000) : undefined;
    const result = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadOpenMotion(tx);
      if (!['electronic_in_meeting', 'written_consent'].includes(m.voteMethod)) throw conflict('This is a voice or roll-call vote; the secretary records it.');
      if (!m.eligibleVoterUids.includes(ctx.uid)) throw forbidden('You are not an eligible voter on this motion (you may not have been marked present).');
      const voteRef = boardDoc('lrs_board_votes', `${motionId}_${ctx.uid}`);
      const existing = await tx.get(voteRef);
      let attestation: string | undefined;
      if (m.voteMethod === 'written_consent') {
        if (assertBoolean(body.attest, 'attest') !== true) throw badRequest('Please confirm the written-consent attestation.');
        attestation = vote === 'aye'
          ? `I, ${displayName(ctx)}, consent in writing to the following action without a meeting: "${m.text}" (motion ${m.motionNumber}).`
          : `I, ${displayName(ctx)}, do NOT consent (${vote}) to motion ${m.motionNumber}: "${m.text}".`;
      }
      let disclosureId: string | undefined;
      if (vote === 'recuse') {
        const dRef = boardCollection('lrs_board_conflict_disclosures').doc();
        disclosureId = dRef.id;
        tx.create(dRef, { ...newAuditFields(orgId, ctx.uid), uid: ctx.uid, memberName: displayName(ctx), scope: 'motion', motionId, description: conflictDescription, disclosedAt: Timestamp.now() });
      }
      const data = {
        motionId,
        uid: ctx.uid,
        memberName: displayName(ctx),
        vote,
        ...(recusalReason ? { recusalReason } : {}),
        ...(disclosureId ? { conflictDisclosureId: disclosureId } : {}),
        castAt: Timestamp.now(),
        castVia: m.voteMethod === 'written_consent' ? 'written_consent' : 'self_electronic',
        ...(attestation ? { writtenConsentAttestation: attestation } : {}),
        motionClosed: false,
      };
      if (existing.exists) {
        const prev = existing.data() as BoardVote;
        tx.update(voteRef, { ...data, changeCount: (prev.changeCount || 0) + 1, ...touchFields(ctx.uid) });
        await audit.log({ action: 'vote.change', targetCollection: 'lrs_board_votes', targetId: voteRef.id, summary: `${displayName(ctx)} changed their vote on motion ${m.motionNumber}.`, before: { vote: prev.vote }, after: { vote } });
      } else {
        tx.create(voteRef, { ...newAuditFields(orgId, ctx.uid), ...data, changeCount: 0 });
        await audit.log({ action: 'vote.cast', targetCollection: 'lrs_board_votes', targetId: voteRef.id, summary: `${displayName(ctx)} voted on motion ${m.motionNumber}.`, after: { vote } });
      }
      if (disclosureId) await audit.log({ action: 'conflict.disclose', targetCollection: 'lrs_board_conflict_disclosures', targetId: disclosureId, summary: `${displayName(ctx)} recused from motion ${m.motionNumber} and filed a disclosure.` });
      audit.flush();
      return { vote, changed: existing.exists };
    });
    return json(req, result);
  }

  if (action === 'record') {
    const entries = Array.isArray(body.entries) ? body.entries : [];
    const unanimousAye = body.unanimousAye === true;
    if (!entries.length && !unanimousAye) throw badRequest('Enter at least one vote.');
    const count = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadOpenMotion(tx);
      if (m.voteMethod === 'written_consent') throw conflict('Written consent must be given by each director personally.');
      const membersSnap = await tx.get(boardCollection('lrs_board_members').where('organizationId', '==', orgId).where('status', '==', 'active'));
      const byUid = new Map(membersSnap.docs.map((d) => [(d.data() as BoardMember).uid, d.data() as BoardMember]));
      const existingVotes = await tx.get(boardCollection('lrs_board_votes').where('organizationId', '==', orgId).where('motionId', '==', motionId));
      const existingByUid = new Map(existingVotes.docs.map((d) => [d.get('uid') as string, d]));
      const planned = new Map<string, { vote: VoteChoice; recusalReason?: string }>();
      for (const raw of entries) {
        const e = raw as Record<string, unknown>;
        const uid = assertDocId(e.uid, 'uid');
        if (!m.eligibleVoterUids.includes(uid)) throw badRequest(`${byUid.get(uid)?.displayName || 'A member'} is not an eligible voter on this motion.`);
        const vote = assertVoteChoice(e.vote);
        planned.set(uid, { vote, ...(vote === 'recuse' ? { recusalReason: assertNonEmptyString(e.recusalReason, 'recusalReason', 500) } : {}) });
      }
      if (unanimousAye) {
        for (const uid of m.eligibleVoterUids) {
          const ex = existingByUid.get(uid);
          if (!planned.has(uid) && !(ex && ex.get('vote') === 'recuse')) planned.set(uid, { vote: 'aye' });
        }
      }
      for (const [uid, v] of planned) {
        const ref = boardDoc('lrs_board_votes', `${motionId}_${uid}`);
        const ex = existingByUid.get(uid);
        const data = { motionId, uid, memberName: byUid.get(uid)?.displayName || uid, vote: v.vote, ...(v.recusalReason ? { recusalReason: v.recusalReason } : {}), castAt: Timestamp.now(), castVia: 'recorded_by_secretary', recordedByUid: ctx.uid, motionClosed: false };
        if (ex) tx.update(ref, { ...data, changeCount: ((ex.get('changeCount') as number) || 0) + 1, ...touchFields(ctx.uid) });
        else tx.create(ref, { ...newAuditFields(orgId, ctx.uid), ...data, changeCount: 0 });
      }
      await audit.log({ action: 'vote.record', targetCollection: 'lrs_board_motions', targetId: motionId, summary: `${displayName(ctx)} recorded ${planned.size} vote(s) on motion ${m.motionNumber}${unanimousAye ? ' (unanimous aye)' : ''}.` });
      audit.flush();
      return planned.size;
    });
    return json(req, { recorded: count });
  }

  throw badRequest('Unknown action.');
});
