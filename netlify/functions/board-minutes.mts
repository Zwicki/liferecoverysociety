import { assertDocId, assertNonEmptyString, assertOptionalString, assertRecord } from '../../src/shared/board/validate';
import { emptyMinutesDraft } from '../../src/shared/board/renderMinutes';
import { toMillis } from '../../src/shared/board/quorum';
import type { BoardMeeting, BoardMinutes, MinutesDraft } from '../../src/shared/board/types';
import { displayName, OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg, governanceOf } from '../lib/board/common';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, forbidden, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { renderBoth } from '../lib/board/minutes';
import { activeMembers, notify, recipientsFromMembers } from '../lib/board/notify';
import { normalizeMinutesDraft } from '../lib/board/prompts';

const OFFICER_ACTIONS = new Set(['create-manual', 'edit', 'resolve-flag', 'distribute', 'resolve-comment', 'mark-pending-approval']);

export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST' && req.method !== 'PATCH') throw badRequest('Use POST or PATCH.');
  const action = getAction(req);
  const body = await readJson(req, 800_000);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, OFFICER_ACTIONS.has(action) ? { roles: OFFICERS } : {});
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;

  if (action === 'create-manual') {
    const meetingId = assertDocId(body.meetingId, 'meetingId');
    const org = await getOrg(orgId);
    const id = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const mSnap = await tx.get(boardDoc('lrs_board_meetings', meetingId));
      if (!mSnap.exists || mSnap.get('organizationId') !== orgId) throw notFound('Meeting not found.');
      const meeting = mSnap.data() as BoardMeeting;
      const existing = await tx.get(boardCollection('lrs_board_minutes').where('organizationId', '==', orgId).where('meetingId', '==', meetingId));
      if (existing.docs.some((d) => d.get('status') !== 'superseded')) throw conflict('Minutes already exist for this meeting.');
      const date = new Date(toMillis(meeting.calledToOrderAt) || toMillis(meeting.scheduledStart) || Date.now()).toISOString().slice(0, 10);
      const draft = emptyMinutesDraft({ organizationName: org.name, meetingTitle: meeting.title, meetingType: meeting.meetingType, date, location: meeting.location || (meeting.isVirtual ? 'Virtual' : null) });
      const byStatus = (s: string) => (meeting.attendance || []).filter((x) => x.status === s).map((x) => x.name);
      draft.attendance = { present: byStatus('present'), absent: byStatus('absent'), excused: byStatus('excused'), guests: (meeting.guests || []).map((g) => g.name) };
      if (meeting.quorumSnapshot) {
        draft.quorum = { required: meeting.quorumSnapshot.required, present: meeting.quorumSnapshot.presentVoting, met: meeting.quorumSnapshot.met, statement: meeting.quorumSnapshot.met ? `A quorum was present (${meeting.quorumSnapshot.presentVoting} of ${meeting.seatedVotingCount} voting directors).` : 'A quorum was NOT present at call to order.' };
      }
      const ref = boardCollection('lrs_board_minutes').doc();
      tx.create(ref, { ...newAuditFields(orgId, ctx.uid), meetingId, versionNumber: existing.size + 1, status: 'in_review', body: draft, ...renderBoth(draft), flags: [], motionSuggestions: [], distributedTo: [], isPublished: false });
      tx.update(boardDoc('lrs_board_meetings', meetingId), { status: 'minutes_draft', currentMinutesId: ref.id, ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.create_manual', targetCollection: 'lrs_board_minutes', targetId: ref.id, summary: `Manual minutes started for "${meeting.title}".` });
      audit.flush();
      return ref.id;
    });
    return json(req, { minutesId: id });
  }

  const minutesId = assertDocId(body.minutesId ?? body.commentMinutesId, 'minutesId');
  const minutesRef = boardDoc('lrs_board_minutes', minutesId);
  const loadMinutes = async (tx: FirebaseFirestore.Transaction) => {
    const snap = await tx.get(minutesRef);
    if (!snap.exists || snap.get('organizationId') !== orgId) throw notFound('Minutes not found.');
    return snap.data() as BoardMinutes;
  };

  if (action === 'edit') {
    const raw = assertRecord(body.body, 'body');
    const result = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMinutes(tx);
      if (['approved', 'superseded'].includes(m.status)) throw conflict('These minutes are locked.');
      const draft: MinutesDraft = normalizeMinutesDraft(raw, m.body.header);
      delete draft.flags;
      const rendered = renderBoth(draft);
      if (['distributed', 'pending_approval'].includes(m.status)) {
        // Edits after distribution create a new version for transparency
        const ref = boardCollection('lrs_board_minutes').doc();
        tx.create(ref, { ...m, ...newAuditFields(orgId, ctx.uid), versionNumber: m.versionNumber + 1, previousVersionId: minutesId, status: 'in_review', body: draft, ...rendered, distributedTo: [], distributedAt: null, reviewDeadline: null });
        tx.update(minutesRef, { status: 'superseded', ...touchFields(ctx.uid) });
        tx.update(boardDoc('lrs_board_meetings', m.meetingId), { currentMinutesId: ref.id, status: 'minutes_draft', ...touchFields(ctx.uid) });
        await audit.log({ action: 'minutes.revise', targetCollection: 'lrs_board_minutes', targetId: ref.id, summary: `Minutes revised after distribution (v${m.versionNumber + 1}); must be redistributed.`, before: m.body, after: draft });
        audit.flush();
        return { minutesId: ref.id, newVersion: true };
      }
      tx.update(minutesRef, { body: draft, ...rendered, status: 'in_review', ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.edit', targetCollection: 'lrs_board_minutes', targetId: minutesId, summary: `Minutes v${m.versionNumber} edited.`, before: m.body, after: draft });
      audit.flush();
      return { minutesId, newVersion: false };
    });
    return json(req, result);
  }

  if (action === 'resolve-flag') {
    const flagId = assertNonEmptyString(body.flagId, 'flagId', 120);
    const note = assertNonEmptyString(body.resolutionNote, 'resolutionNote', 1000);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMinutes(tx);
      if (['approved', 'superseded'].includes(m.status)) throw conflict('These minutes are locked.');
      const flags = m.flags.map((f) => (f.id === flagId ? { ...f, resolved: true, resolvedBy: ctx.uid, resolvedAt: Timestamp.now(), resolutionNote: note } : f));
      if (!flags.some((f) => f.id === flagId)) throw notFound('Flag not found.');
      tx.update(minutesRef, { flags, ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.flag.resolve', targetCollection: 'lrs_board_minutes', targetId: minutesId, summary: `Flag resolved: ${note.slice(0, 120)}` });
      audit.flush();
    });
    return json(req, { resolved: true });
  }

  if (action === 'distribute') {
    const org = await getOrg(orgId);
    const gov = governanceOf(org);
    const members = await activeMembers(orgId);
    const meetingTitle = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMinutes(tx);
      if (!['ai_draft', 'in_review'].includes(m.status)) throw conflict('These minutes cannot be distributed in their current state.');
      const blockers = m.flags.filter((f) => f.severity === 'blocker' && !f.resolved);
      if (blockers.length) throw conflict(`Resolve ${blockers.length} blocking issue(s) before distributing.`);
      const deadline = Timestamp.fromMillis(Date.now() + gov.minutesReviewWindowDays * 86400000);
      tx.update(minutesRef, { status: 'distributed', distributedAt: Timestamp.now(), distributedTo: members.map((x) => x.uid), reviewDeadline: deadline, ...touchFields(ctx.uid) });
      tx.update(boardDoc('lrs_board_meetings', m.meetingId), { status: 'minutes_in_review', ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.distribute', targetCollection: 'lrs_board_minutes', targetId: minutesId, summary: `Draft minutes v${m.versionNumber} distributed to ${members.length} members for review.` });
      audit.flush();
      return m.body.header.meetingTitle;
    });
    const m = (await minutesRef.get()).data() as BoardMinutes;
    await notify(orgId, recipientsFromMembers(members), { type: 'minutes_distributed', title: `Draft minutes for review: ${meetingTitle}`, body: `Please review and comment within ${gov.minutesReviewWindowDays} days. Formal approval will be at the next meeting.`, link: `/board/meetings/${m.meetingId}/minutes` }, ctx.uid);
    return json(req, { distributed: true });
  }

  if (action === 'mark-pending-approval') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMinutes(tx);
      if (m.status !== 'distributed') throw conflict('Only distributed minutes can be marked ready for approval.');
      tx.update(minutesRef, { status: 'pending_approval', ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.pending_approval', targetCollection: 'lrs_board_minutes', targetId: minutesId, summary: 'Minutes marked ready for approval at the next meeting.' });
      audit.flush();
    });
    return json(req, { ok: true });
  }

  if (action === 'comment') {
    const text = assertNonEmptyString(body.text, 'text', 4000);
    const minutesPath = assertOptionalString(body.minutesPath, 'minutesPath', 200);
    const id = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMinutes(tx);
      if (!['distributed', 'pending_approval', 'in_review', 'ai_draft'].includes(m.status)) throw conflict('Comments are closed for these minutes.');
      if (['in_review', 'ai_draft'].includes(m.status) && !OFFICERS.includes(ctx.role)) throw forbidden('These minutes have not been distributed yet.');
      const ref = boardCollection('lrs_board_minutes_comments').doc();
      tx.create(ref, { ...newAuditFields(orgId, ctx.uid), minutesId, meetingId: m.meetingId, authorUid: ctx.uid, authorName: displayName(ctx), ...(minutesPath ? { minutesPath } : {}), text, status: 'open' });
      await audit.log({ action: 'minutes.comment', targetCollection: 'lrs_board_minutes_comments', targetId: ref.id, summary: `${displayName(ctx)} commented on minutes v${m.versionNumber}.` });
      audit.flush();
      return ref.id;
    });
    return json(req, { commentId: id });
  }

  if (action === 'resolve-comment') {
    const commentId = assertDocId(body.commentId, 'commentId');
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const ref = boardDoc('lrs_board_minutes_comments', commentId);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('organizationId') !== orgId) throw notFound('Comment not found.');
      tx.update(ref, { status: 'resolved', resolvedBy: ctx.uid, resolvedAt: Timestamp.now(), ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.comment.resolve', targetCollection: 'lrs_board_minutes_comments', targetId: commentId, summary: 'Comment resolved.' });
      audit.flush();
    });
    return json(req, { resolved: true });
  }

  throw badRequest('Unknown action.');
});
