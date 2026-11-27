import {
  assertBoolean,
  assertDocId,
  assertEnum,
  assertIsoDateTime,
  assertMeetingType,
  assertNonEmptyString,
  assertOptionalString,
} from '../../src/shared/board/validate';
import type { AttendanceEntry, BoardMeeting, BoardMember } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg, governanceOf } from '../lib/board/common';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { activeMembers, notify, recipientsFromMembers } from '../lib/board/notify';
import { evaluateQuorum, presentVotingMembers, quorumRequired, seatedVotingCount } from '../../src/shared/board/quorum';

export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST' && req.method !== 'PATCH') throw badRequest('Use POST or PATCH.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;
  const org = await getOrg(orgId);
  const gov = governanceOf(org);

  if (action === 'create') {
    const title = assertNonEmptyString(body.title, 'title');
    const meetingType = assertMeetingType(body.meetingType);
    const scheduledStart = assertIsoDateTime(body.scheduledStart, 'scheduledStart');
    const scheduledEnd = body.scheduledEnd ? assertIsoDateTime(body.scheduledEnd, 'scheduledEnd') : undefined;
    const location = assertOptionalString(body.location, 'location', 300);
    const isVirtual = assertBoolean(body.isVirtual ?? false, 'isVirtual');
    const videoLink = assertOptionalString(body.videoLink, 'videoLink', 500);
    const recordingEnabled = assertBoolean(body.recordingEnabled ?? true, 'recordingEnabled');

    const members = await activeMembers(orgId);
    const seated = seatedVotingCount(members);
    const pendingMinutes = await boardCollection('lrs_board_minutes')
      .where('organizationId', '==', orgId)
      .where('status', 'in', ['distributed', 'pending_approval'])
      .get();

    const meetingId = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const ref = boardCollection('lrs_board_meetings').doc();
      const attendance: AttendanceEntry[] = members
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .map((m) => ({ uid: m.uid, name: m.displayName, isVotingMember: m.isVotingMember, status: 'absent' }));
      const meeting = {
        ...newAuditFields(orgId, ctx.uid),
        title,
        meetingType,
        scheduledStart: Timestamp.fromDate(new Date(scheduledStart)),
        ...(scheduledEnd ? { scheduledEnd: Timestamp.fromDate(new Date(scheduledEnd)) } : {}),
        ...(location ? { location } : {}),
        isVirtual,
        ...(videoLink ? { videoLink } : {}),
        status: 'scheduled',
        attendance,
        guests: [],
        seatedVotingCount: seated,
        quorumRequired: quorumRequired(gov.quorumRule, seated),
        recordingEnabled,
        recordingConsentConfirmed: false,
        recordingSecretaryUid: ctx.uid,
        legalHold: false,
      };
      tx.create(ref, meeting);
      const items: Array<Record<string, unknown>> = [
        { order: 1, title: 'Call to order and roll call', itemType: 'call_to_order' },
        ...pendingMinutes.docs.map((m, i) => ({
          order: 2 + i,
          title: `Approval of minutes: ${(m.get('body')?.header?.meetingTitle as string) || 'prior meeting'}`,
          itemType: 'approval_of_minutes',
          linkedMinutesId: m.id,
        })),
        { order: 99, title: 'Adjournment', itemType: 'adjournment' },
      ];
      for (const it of items) {
        tx.create(boardCollection('lrs_board_agenda_items').doc(), {
          ...newAuditFields(orgId, ctx.uid),
          meetingId: ref.id,
          isClosedSession: false,
          status: 'pending',
          ...it,
        });
      }
      await audit.log({ action: 'meeting.create', targetCollection: 'lrs_board_meetings', targetId: ref.id, summary: `Meeting "${title}" scheduled for ${scheduledStart}.`, after: meeting });
      audit.flush();
      return ref.id;
    });
    return json(req, { meetingId });
  }

  const meetingId = assertDocId(body.meetingId, 'meetingId');
  const meetingRef = boardDoc('lrs_board_meetings', meetingId);
  const loadMeeting = async (tx: FirebaseFirestore.Transaction) => {
    const snap = await tx.get(meetingRef);
    if (!snap.exists || snap.get('organizationId') !== orgId) throw notFound('Meeting not found.');
    return snap.data() as BoardMeeting;
  };

  if (action === 'update') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMeeting(tx);
      if (['minutes_approved', 'cancelled'].includes(m.status)) throw conflict('This meeting can no longer be edited.');
      const update: Record<string, unknown> = { ...touchFields(ctx.uid) };
      if (body.title !== undefined) update.title = assertNonEmptyString(body.title, 'title');
      if (body.meetingType !== undefined) update.meetingType = assertMeetingType(body.meetingType);
      if (body.scheduledStart !== undefined) update.scheduledStart = Timestamp.fromDate(new Date(assertIsoDateTime(body.scheduledStart, 'scheduledStart')));
      if (body.location !== undefined) update.location = assertOptionalString(body.location, 'location', 300) || '';
      if (body.isVirtual !== undefined) update.isVirtual = assertBoolean(body.isVirtual, 'isVirtual');
      if (body.videoLink !== undefined) update.videoLink = assertOptionalString(body.videoLink, 'videoLink', 500) || '';
      if (body.recordingEnabled !== undefined) update.recordingEnabled = assertBoolean(body.recordingEnabled, 'recordingEnabled');
      tx.update(meetingRef, update);
      await audit.log({ action: 'meeting.update', targetCollection: 'lrs_board_meetings', targetId: meetingId, summary: `Meeting "${m.title}" updated.`, before: m, after: { ...m, ...update } });
      audit.flush();
    });
    return json(req, { updated: true });
  }

  if (action === 'send-notice') {
    const m = (await meetingRef.get()).data() as BoardMeeting | undefined;
    if (!m || m.organizationId !== orgId) throw notFound('Meeting not found.');
    const members = await activeMembers(orgId);
    const when = (m.scheduledStart as Timestamp).toDate().toLocaleString('en-US', { timeZone: org.timezone || 'America/New_York', dateStyle: 'full', timeStyle: 'short' });
    await notify(orgId, recipientsFromMembers(members), {
      type: 'meeting_notice',
      title: `Meeting notice: ${m.title}`,
      body: `Scheduled for ${when}.${m.isVirtual ? ' Virtual attendance available.' : ''}`,
      link: `/board/meetings/${meetingId}`,
    }, ctx.uid);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      await loadMeeting(tx);
      tx.update(meetingRef, { noticeSentAt: Timestamp.now(), ...touchFields(ctx.uid) });
      await audit.log({ action: 'meeting.notice', targetCollection: 'lrs_board_meetings', targetId: meetingId, summary: `Notice sent to ${members.length} members.` });
      audit.flush();
    });
    return json(req, { notified: members.length });
  }

  if (action === 'attendance') {
    const entries = Array.isArray(body.entries) ? body.entries : [];
    if (entries.length === 0 && body.guests === undefined) throw badRequest('No attendance changes provided.');
    const result = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMeeting(tx);
      if (['minutes_approved', 'cancelled'].includes(m.status)) throw conflict('Attendance is locked for this meeting.');
      const membersSnap = await tx.get(boardCollection('lrs_board_members').where('organizationId', '==', orgId).where('status', '==', 'active'));
      const members = membersSnap.docs.map((d) => d.data() as BoardMember);
      const att = [...(m.attendance || [])];
      for (const m2 of members) {
        if (!att.some((a) => a.uid === m2.uid)) att.push({ uid: m2.uid, name: m2.displayName, isVotingMember: m2.isVotingMember, status: 'absent' });
      }
      const now = Timestamp.now();
      for (const raw of entries) {
        const e = raw as Record<string, unknown>;
        const uid = assertDocId(e.uid, 'uid');
        const idx = att.findIndex((a) => a.uid === uid);
        if (idx < 0) throw badRequest('Unknown member in attendance.');
        const cur = { ...att[idx] };
        if (e.status !== undefined) cur.status = assertEnum(e.status, 'status', ['present', 'absent', 'excused'] as const);
        if (e.attendedVia !== undefined) {
          cur.attendedVia = assertEnum(e.attendedVia, 'attendedVia', ['in_person', 'video', 'phone'] as const);
          if (cur.attendedVia !== 'in_person' && !gov.allowRemoteAttendance) throw conflict('Remote attendance is not allowed by the board settings.');
        }
        if (e.markArrived === true) { cur.status = 'present'; cur.arrivedAt = now; delete cur.departedAt; }
        if (e.markDeparted === true) cur.departedAt = now;
        if (e.clearDeparted === true) delete cur.departedAt;
        if (cur.status === 'present' && !cur.arrivedAt) cur.arrivedAt = now;
        att[idx] = cur;
      }
      const guests = body.guests !== undefined
        ? (Array.isArray(body.guests) ? body.guests : []).slice(0, 100).map((g) => {
            const r = g as Record<string, unknown>;
            return { name: assertNonEmptyString(r.name, 'guest name', 120), ...(r.affiliation ? { affiliation: assertOptionalString(r.affiliation, 'affiliation', 120) } : {}) };
          })
        : m.guests || [];
      const seated = seatedVotingCount(members);
      const q = evaluateQuorum({ rule: gov.quorumRule, seatedVoting: seated, presentVotingCount: presentVotingMembers(att).length });
      tx.update(meetingRef, { attendance: att, guests, seatedVotingCount: seated, quorumRequired: q.required, ...touchFields(ctx.uid) });
      await audit.log({ action: 'meeting.attendance', targetCollection: 'lrs_board_meetings', targetId: meetingId, summary: `Attendance updated (${q.presentVoting} voting present; quorum ${q.met ? 'met' : 'NOT met'}).` });
      audit.flush();
      return q;
    });
    return json(req, { quorum: result });
  }

  if (action === 'call-to-order') {
    const presidingUid = assertDocId(body.presidingUid, 'presidingUid');
    const consent = assertBoolean(body.recordingConsentConfirmed ?? false, 'recordingConsentConfirmed');
    const q = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMeeting(tx);
      if (m.status !== 'scheduled') throw conflict('This meeting has already been called to order.');
      const membersSnap = await tx.get(boardCollection('lrs_board_members').where('organizationId', '==', orgId).where('status', '==', 'active'));
      const seated = seatedVotingCount(membersSnap.docs.map((d) => d.data() as BoardMember));
      const q = evaluateQuorum({ rule: gov.quorumRule, seatedVoting: seated, presentVotingCount: presentVotingMembers(m.attendance || []).length });
      const now = Timestamp.now();
      tx.update(meetingRef, {
        status: 'in_progress',
        calledToOrderAt: now,
        presidingUid,
        recordingSecretaryUid: ctx.uid,
        seatedVotingCount: seated,
        quorumRequired: q.required,
        quorumSnapshot: { at: now, presentVoting: q.presentVoting, required: q.required, met: q.met },
        recordingConsentConfirmed: consent,
        ...(consent ? { recordingConsentConfirmedBy: ctx.uid, recordingConsentConfirmedAt: now } : {}),
        ...touchFields(ctx.uid),
      });
      await audit.log({ action: 'meeting.call_to_order', targetCollection: 'lrs_board_meetings', targetId: meetingId, summary: `Called to order. ${q.presentVoting} of ${seated} voting directors present; quorum ${q.met ? 'met' : 'NOT met'} (${q.required} required). Recording consent ${consent ? 'confirmed' : 'not confirmed'}.` });
      audit.flush();
      return q;
    });
    return json(req, { quorum: q });
  }

  if (action === 'adjourn' || action === 'cancel') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const m = await loadMeeting(tx);
      if (action === 'adjourn' && m.status !== 'in_progress') throw conflict('Only a meeting in progress can be adjourned.');
      if (action === 'cancel' && m.status !== 'scheduled') throw conflict('Only a scheduled meeting can be cancelled.');
      tx.update(meetingRef, action === 'adjourn'
        ? { status: 'adjourned', adjournedAt: Timestamp.now(), ...touchFields(ctx.uid) }
        : { status: 'cancelled', ...touchFields(ctx.uid) });
      await audit.log({ action: `meeting.${action}`, targetCollection: 'lrs_board_meetings', targetId: meetingId, summary: `Meeting "${m.title}" ${action === 'adjourn' ? 'adjourned' : 'cancelled'}.` });
      audit.flush();
    });
    return json(req, { ok: true });
  }

  throw badRequest('Unknown action.');
});
