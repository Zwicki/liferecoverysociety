import {
  assertBoolean,
  assertDocId,
  assertIsoDateTime,
  assertMotionType,
  assertNonEmptyString,
  assertOptionalString,
  assertVoteChoice,
  assertVoteMethod,
  MAX_MOTION_TEXT,
} from '../../src/shared/board/validate';
import { evaluateQuorum, presentVotingMembers, seatedVotingCount } from '../../src/shared/board/quorum';
import type { BoardMeeting, BoardMember, BoardMinutes, BoardMotion, MotionSuggestion } from '../../src/shared/board/types';
import type { VoteChoice } from '../../src/shared/board/constants';
import { OFFICERS, requireBoardAuth, isOfficer, displayName } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg, governanceOf } from '../lib/board/common';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, forbidden, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { closeMotion, nextMotionNumber } from '../lib/board/motions';
import { notify, recipientsFromMembers } from '../lib/board/notify';

export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, {});
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;
  const org = await getOrg(orgId);
  const gov = governanceOf(org);
  const requireOfficer = () => {
    if (!isOfficer(ctx.role)) throw forbidden('Only officers can do this.');
  };

  const loadMembers = async (tx: FirebaseFirestore.Transaction) => {
    const s = await tx.get(boardCollection('lrs_board_members').where('organizationId', '==', orgId).where('status', '==', 'active'));
    return s.docs.map((d) => d.data() as BoardMember);
  };

  // ---------- create / record ----------
  if (action === 'create' || action === 'record') {
    const meetingId = body.meetingId ? assertDocId(body.meetingId, 'meetingId') : null;
    if (meetingId || action === 'record') requireOfficer();
    if (!meetingId && action === 'create') {
      if (!gov.allowBetweenMeetingVoting) throw forbidden('Between-meeting actions are turned off in board settings.');
      if (!ctx.member?.isVotingMember && !isOfficer(ctx.role)) throw forbidden('Only voting directors can propose a written-consent action.');
    }
    const text = assertNonEmptyString(body.text, 'text', MAX_MOTION_TEXT);
    let motionType = assertMotionType(body.motionType ?? 'main');
    let voteMethod = assertVoteMethod(body.voteMethod ?? (meetingId ? 'roll_call' : 'written_consent'));
    if (!meetingId) {
      if (gov.betweenMeetingRequiresUnanimousWrittenConsent) {
        voteMethod = 'written_consent';
        if (!['approve_minutes', 'adopt_policy', 'adopt_bylaw_amendment', 'publish_item'].includes(motionType)) motionType = 'unanimous_written_consent';
      } else if (voteMethod !== 'written_consent') {
        voteMethod = 'written_consent';
      }
    } else {
      if (voteMethod === 'written_consent') throw badRequest('Written consent is only for between-meeting actions.');
      if (voteMethod === 'electronic_in_meeting' && !gov.allowElectronicInMeetingVoting) throw conflict('Electronic in-meeting voting is turned off.');
      if (motionType === 'unanimous_written_consent') throw badRequest('Use a between-meeting action for written consent.');
    }
    const requiresSecond = meetingId ? (body.requiresSecond !== undefined ? assertBoolean(body.requiresSecond, 'requiresSecond') : gov.secondRequiredByDefault) : false;
    const movedByUid = body.movedByUid ? assertDocId(body.movedByUid, 'movedByUid') : ctx.uid;
    const secondedByUid = body.secondedByUid ? assertDocId(body.secondedByUid, 'secondedByUid') : undefined;
    const agendaItemId = assertOptionalString(body.agendaItemId, 'agendaItemId', 128);
    const linkedDocumentVersionId = body.linkedDocumentVersionId ? assertDocId(body.linkedDocumentVersionId, 'linkedDocumentVersionId') : undefined;
    const linkedMinutesId = body.linkedMinutesId ? assertDocId(body.linkedMinutesId, 'linkedMinutesId') : undefined;
    const linkedPublicSourceId = body.linkedPublicSourceId ? assertDocId(body.linkedPublicSourceId, 'linkedPublicSourceId') : undefined;
    const sourceSegmentIds = Array.isArray(body.sourceSegmentIds) ? body.sourceSegmentIds.slice(0, 50).map(String) : [];
    const suggestion = body.fromSuggestion ? { minutesId: assertDocId((body.fromSuggestion as Record<string, unknown>).minutesId, 'minutesId'), tempId: assertNonEmptyString((body.fromSuggestion as Record<string, unknown>).tempId, 'tempId', 60) } : null;
    const recordEntries = action === 'record' ? (Array.isArray(body.votes) ? body.votes : []) : [];
    const unanimousAye = action === 'record' && body.unanimousAye === true;
    if (action === 'record' && !meetingId) throw badRequest('Recording a taken vote requires a meeting.');
    if (action === 'record' && recordEntries.length === 0 && !unanimousAye) throw badRequest('Enter the votes, or choose unanimous aye.');
    if ((motionType === 'adopt_policy' || motionType === 'adopt_bylaw_amendment') && !linkedDocumentVersionId) throw badRequest('Choose the document version to adopt.');
    if (motionType === 'approve_minutes' && !linkedMinutesId) throw badRequest('Choose the minutes to approve.');

    const created = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const counter = await nextMotionNumber(tx, orgId);
      const members = await loadMembers(tx);
      const byUid = new Map(members.map((m) => [m.uid, m]));
      let meeting: BoardMeeting | null = null;
      if (meetingId) {
        const ms = await tx.get(boardDoc('lrs_board_meetings', meetingId));
        if (!ms.exists || ms.get('organizationId') !== orgId) throw notFound('Meeting not found.');
        meeting = ms.data() as BoardMeeting;
        if (action === 'create' && meeting.status !== 'in_progress') throw conflict('Motions can only be made while the meeting is in progress.');
        if (action === 'record' && !['in_progress', 'adjourned', 'minutes_draft', 'minutes_in_review'].includes(meeting.status)) throw conflict('Votes can no longer be recorded for this meeting.');
      }
      if (linkedDocumentVersionId) {
        const v = await tx.get(boardDoc('lrs_board_document_versions', linkedDocumentVersionId));
        if (!v.exists || v.get('organizationId') !== orgId) throw notFound('Document version not found.');
        if (v.get('status') !== 'proposed') throw conflict('Only a version marked "proposed" can be adopted by motion.');
      }
      if (linkedMinutesId) {
        const mm = await tx.get(boardDoc('lrs_board_minutes', linkedMinutesId));
        if (!mm.exists || mm.get('organizationId') !== orgId) throw notFound('Minutes not found.');
        if (!['distributed', 'pending_approval'].includes(mm.get('status'))) throw conflict('Those minutes are not awaiting approval.');
      }
      let suggestionMinutes: BoardMinutes | null = null;
      if (suggestion) {
        const sm = await tx.get(boardDoc('lrs_board_minutes', suggestion.minutesId));
        if (!sm.exists || sm.get('organizationId') !== orgId) throw notFound('Minutes not found.');
        suggestionMinutes = sm.data() as BoardMinutes;
      }
      const mover = byUid.get(movedByUid);
      if (!mover) throw badRequest('The mover must be an active board member.');
      const seconder = secondedByUid ? byUid.get(secondedByUid) : undefined;
      if (secondedByUid && !seconder) throw badRequest('The seconder must be an active board member.');
      if (secondedByUid && secondedByUid === movedByUid) throw badRequest('A member cannot second their own motion.');

      const ref = boardCollection('lrs_board_motions').doc();
      const motion: Record<string, unknown> = {
        ...newAuditFields(orgId, ctx.uid),
        meetingId,
        ...(agendaItemId ? { agendaItemId } : {}),
        motionNumber: counter.number,
        motionType,
        text,
        movedByUid,
        movedByName: mover.displayName,
        ...(seconder ? { secondedByUid, secondedByName: seconder.displayName } : {}),
        requiresSecond,
        voteMethod,
        status: requiresSecond && !seconder ? 'pending_second' : 'draft',
        rulesSnapshot: gov,
        eligibleVoterUids: [],
        ...(linkedDocumentVersionId ? { linkedDocumentVersionId } : {}),
        ...(linkedMinutesId ? { linkedMinutesId } : {}),
        ...(linkedPublicSourceId ? { linkedPublicSourceId } : {}),
        origin: suggestion ? 'ai_suggestion_confirmed' : 'manual',
        sourceSegmentIds,
      };

      if (action === 'record' && meeting) {
        // A vote already taken in the meeting, recorded by the secretary.
        const present = presentVotingMembers(meeting.attendance || []);
        const q = evaluateQuorum({ rule: gov.quorumRule, seatedVoting: seatedVotingCount(members), presentVotingCount: present.length });
        const eligible = present.map((p) => p.uid);
        const entries = new Map<string, { vote: VoteChoice; recusalReason?: string }>();
        for (const raw of recordEntries) {
          const e = raw as Record<string, unknown>;
          const uid = assertDocId(e.uid, 'uid');
          if (!eligible.includes(uid)) throw badRequest(`${byUid.get(uid)?.displayName || 'A member'} is not marked present as a voting director.`);
          const vote = assertVoteChoice(e.vote);
          entries.set(uid, { vote, ...(vote === 'recuse' ? { recusalReason: assertNonEmptyString(e.recusalReason, 'recusalReason', 500) } : {}) });
        }
        if (unanimousAye) for (const uid of eligible) if (!entries.has(uid)) entries.set(uid, { vote: 'aye' });
        Object.assign(motion, { status: 'open', eligibleVoterUids: eligible, quorumAtOpen: { presentVoting: q.presentVoting, required: q.required, met: q.met }, openedAt: Timestamp.now() });
        tx.create(ref, motion);
        for (const [uid, v] of entries) {
          tx.create(boardDoc('lrs_board_votes', `${ref.id}_${uid}`), {
            ...newAuditFields(orgId, ctx.uid),
            motionId: ref.id,
            uid,
            memberName: byUid.get(uid)!.displayName,
            vote: v.vote,
            ...(v.recusalReason ? { recusalReason: v.recusalReason } : {}),
            castAt: Timestamp.now(),
            castVia: 'recorded_by_secretary',
            recordedByUid: ctx.uid,
            motionClosed: false,
            changeCount: 0,
          });
        }
      } else {
        tx.create(ref, motion);
      }
      counter.stage();
      if (suggestion && suggestionMinutes) {
        const updated: MotionSuggestion[] = (suggestionMinutes.motionSuggestions || []).map((s) => (s.tempId === suggestion.tempId ? { ...s, confirmedMotionId: ref.id } : s));
        tx.update(boardDoc('lrs_board_minutes', suggestion.minutesId), { motionSuggestions: updated, ...touchFields(ctx.uid) });
      }
      await audit.log({ action: action === 'record' ? 'motion.record' : 'motion.create', targetCollection: 'lrs_board_motions', targetId: ref.id, summary: `Motion ${counter.number} ${action === 'record' ? 'recorded' : 'made'} by ${mover.displayName}${suggestion ? ' (confirmed from AI suggestion)' : ''}: ${text.slice(0, 160)}`, after: motion });
      audit.flush();
      return { motionId: ref.id, motionNumber: counter.number };
    });

    if (action === 'record') {
      const closed = await closeMotion({ orgId, motionId: created.motionId, actor, governance: gov });
      return json(req, { ...created, result: closed.result, explanation: closed.explanation });
    }
    return json(req, created);
  }

  const motionId = assertDocId(body.motionId, 'motionId');
  const motionRef = boardDoc('lrs_board_motions', motionId);
  const loadMotion = async (tx: FirebaseFirestore.Transaction) => {
    const s = await tx.get(motionRef);
    if (!s.exists || s.get('organizationId') !== orgId) throw notFound('Motion not found.');
    return s.data() as BoardMotion;
  };

  if (action === 'second') {
    requireOfficer();
    const secondedByUid = assertDocId(body.secondedByUid, 'secondedByUid');
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMotion(tx);
      const members = await loadMembers(tx);
      if (m.status !== 'pending_second') throw conflict('This motion is not waiting for a second.');
      if (secondedByUid === m.movedByUid) throw badRequest('A member cannot second their own motion.');
      const s = members.find((x) => x.uid === secondedByUid);
      if (!s) throw badRequest('The seconder must be an active board member.');
      tx.update(motionRef, { status: 'draft', secondedByUid, secondedByName: s.displayName, ...touchFields(ctx.uid) });
      await audit.log({ action: 'motion.second', targetCollection: 'lrs_board_motions', targetId: motionId, summary: `Motion ${m.motionNumber} seconded by ${s.displayName}.` });
      audit.flush();
    });
    return json(req, { seconded: true });
  }

  if (action === 'open') {
    requireOfficer();
    const opened = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMotion(tx);
      const members = await loadMembers(tx);
      if (m.status !== 'draft') throw conflict(m.status === 'pending_second' ? 'This motion needs a second before the vote.' : 'This motion cannot be opened.');
      const update: Record<string, unknown> = { status: 'open', openedAt: Timestamp.now(), rulesSnapshot: gov, ...touchFields(ctx.uid) };
      let eligible: string[];
      if (m.meetingId) {
        const ms = await tx.get(boardDoc('lrs_board_meetings', m.meetingId));
        const meeting = ms.data() as BoardMeeting;
        if (meeting.status !== 'in_progress') throw conflict('The meeting is not in progress.');
        const present = presentVotingMembers(meeting.attendance || []);
        const q = evaluateQuorum({ rule: gov.quorumRule, seatedVoting: seatedVotingCount(members), presentVotingCount: present.length });
        if (!q.met) throw conflict(`No quorum: ${q.presentVoting} voting directors present, ${q.required} required. The vote cannot be opened.`);
        eligible = present.map((p) => p.uid);
        update.quorumAtOpen = { presentVoting: q.presentVoting, required: q.required, met: q.met };
      } else {
        eligible = members.filter((x) => x.isVotingMember).map((x) => x.uid);
        const requested = body.closesAt ? new Date(assertIsoDateTime(body.closesAt, 'closesAt')).getTime() : Date.now() + gov.writtenConsentWindowDays * 86400000;
        if (requested < Date.now() + 3600000 || requested > Date.now() + 60 * 86400000) throw badRequest('Closing time must be between 1 hour and 60 days from now.');
        update.closesAt = Timestamp.fromMillis(requested);
      }
      update.eligibleVoterUids = eligible;
      tx.update(motionRef, update);
      await audit.log({ action: 'motion.open', targetCollection: 'lrs_board_motions', targetId: motionId, summary: `Voting opened on motion ${m.motionNumber} (${eligible.length} eligible voters, ${m.voteMethod.replace(/_/g, ' ')}).` });
      audit.flush();
      return { m, eligible, members };
    });
    if (['electronic_in_meeting', 'written_consent'].includes(opened.m.voteMethod)) {
      await notify(orgId, recipientsFromMembers(opened.members.filter((x) => opened.eligible.includes(x.uid))), {
        type: 'vote_requested',
        title: `Your vote is requested: motion ${opened.m.motionNumber}`,
        body: opened.m.voteMethod === 'written_consent' ? 'A between-meeting written consent action needs your response.' : 'An electronic ballot is open in the current meeting.',
        link: `/board/vote/${motionId}`,
      }, ctx.uid);
    }
    return json(req, { opened: true, eligible: opened.eligible.length });
  }

  if (action === 'close') {
    requireOfficer();
    const r = await closeMotion({ orgId, motionId, actor, governance: gov, requireVotesForVoice: true });
    return json(req, { result: r.result, explanation: r.explanation });
  }

  if (action === 'withdraw' || action === 'table') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMotion(tx);
      if (!isOfficer(ctx.role) && !(action === 'withdraw' && m.movedByUid === ctx.uid && m.status !== 'open')) throw forbidden('Only officers (or the mover, before voting opens) can do this.');
      if (['closed', 'withdrawn', 'tabled'].includes(m.status)) throw conflict('This motion is already finished.');
      tx.update(motionRef, { status: action === 'withdraw' ? 'withdrawn' : 'tabled', closedAt: Timestamp.now(), ...touchFields(ctx.uid) });
      await audit.log({ action: `motion.${action}`, targetCollection: 'lrs_board_motions', targetId: motionId, summary: `Motion ${m.motionNumber} ${action === 'withdraw' ? 'withdrawn' : 'tabled'} by ${displayName(ctx)}.` });
      audit.flush();
    });
    return json(req, { ok: true });
  }

  throw badRequest('Unknown action.');
});
