import { assertBoolean, assertDocId, assertEnum, assertInt, assertNonEmptyString, assertOptionalString } from '../../src/shared/board/validate';
import type { BoardMeeting, BoardRecording, RecordingRun } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { boardBucket, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';

const MAX_BYTES = 500 * 1024 * 1024;
const ALLOWED_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a', 'audio/m4a', 'video/mp4', 'video/webm', 'video/quicktime'];

function extFor(contentType: string): string {
  if (contentType.includes('webm')) return 'webm';
  if (contentType.includes('ogg')) return 'ogg';
  if (contentType.includes('mpeg')) return 'mp3';
  if (contentType.includes('wav')) return 'wav';
  if (contentType.includes('quicktime')) return 'mov';
  if (contentType.includes('m4a')) return 'm4a';
  return 'mp4';
}

/**
 * Recording lifecycle (officers): start-run, upload-url (V4 signed PUT), finish-run, closed-session.
 * One recording doc per meeting: lrs_board_recordings/{meetingId}. Audio lives only at
 * lrs_board_audio/{orgId}/{meetingId}/run_{n}.{ext} and is reachable only via short-lived signed URLs.
 */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;
  const meetingId = assertDocId(body.meetingId, 'meetingId');
  const recRef = boardDoc('lrs_board_recordings', meetingId);
  const meetingRef = boardDoc('lrs_board_meetings', meetingId);

  const loadBoth = async (tx: FirebaseFirestore.Transaction) => {
    const [mSnap, rSnap] = await Promise.all([tx.get(meetingRef), tx.get(recRef)]);
    if (!mSnap.exists || mSnap.get('organizationId') !== orgId) throw notFound('Meeting not found.');
    return { meeting: mSnap.data() as BoardMeeting, recording: rSnap.exists ? (rSnap.data() as BoardRecording) : null };
  };

  if (action === 'start-run') {
    const source = assertEnum(body.source ?? 'live', 'source', ['live', 'uploaded_file'] as const);
    const result = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { meeting, recording } = await loadBoth(tx);
      if (meeting.status === 'minutes_approved' || meeting.status === 'cancelled') throw conflict('This meeting is closed.');
      if (source === 'live') {
        if (meeting.status !== 'in_progress') throw conflict('Call the meeting to order before recording.');
        if (!meeting.recordingEnabled) throw conflict('Recording is turned off for this meeting.');
        if (!meeting.recordingConsentConfirmed) throw conflict('Confirm that everyone present was told the meeting is being recorded.');
        const openGap = recording?.closedSessionGaps?.some((g) => !g.endedAt);
        if (openGap) throw conflict('The meeting is in closed session. End the closed session before recording.');
        if (recording?.runs?.some((r) => r.uploadStatus === 'recording')) throw conflict('A recording is already in progress. Stop it first.');
      }
      if (recording?.status === 'audio_deleted') throw conflict('Audio for this meeting has been deleted.');
      const runs = [...(recording?.runs || [])];
      const run: RecordingRun = { runIndex: runs.length, startedAt: Timestamp.now(), uploadStatus: 'recording', source };
      runs.push(run);
      if (recording) tx.update(recRef, { runs, status: 'recording', ...touchFields(ctx.uid) });
      else tx.create(recRef, { ...newAuditFields(orgId, ctx.uid), meetingId, runs, closedSessionGaps: [], status: 'recording' });
      await audit.log({ action: 'recording.run.start', targetCollection: 'lrs_board_recordings', targetId: meetingId, summary: `Recording run ${run.runIndex} started (${source}).` });
      audit.flush();
      return { recordingId: meetingId, runIndex: run.runIndex };
    });
    return json(req, result);
  }

  if (action === 'upload-url') {
    const runIndex = assertInt(body.runIndex, 'runIndex', 0, 500);
    const contentType = assertNonEmptyString(body.contentType, 'contentType', 100).split(';')[0].toLowerCase();
    if (!ALLOWED_TYPES.includes(contentType)) throw badRequest('Unsupported audio format.');
    const sizeBytes = assertInt(body.sizeBytes, 'sizeBytes', 1, MAX_BYTES);
    const storagePath = `lrs_board_audio/${orgId}/${meetingId}/run_${runIndex}.${extFor(contentType)}`;
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { recording } = await loadBoth(tx);
      if (!recording || !recording.runs[runIndex]) throw notFound('Recording run not found.');
      const runs = [...recording.runs];
      runs[runIndex] = { ...runs[runIndex], uploadStatus: 'uploading', storagePath, contentType, sizeBytes };
      tx.update(recRef, { runs, ...touchFields(ctx.uid) });
      await audit.log({ action: 'recording.run.upload_url', targetCollection: 'lrs_board_recordings', targetId: meetingId, summary: `Upload authorized for run ${runIndex} (${Math.round(sizeBytes / 1024 / 1024)} MB).` });
      audit.flush();
    });
    const expires = Date.now() + 30 * 60 * 1000;
    const [url] = await boardBucket().file(storagePath).getSignedUrl({ version: 'v4', action: 'write', expires, contentType });
    return json(req, { url, storagePath, contentType, expiresAt: new Date(expires).toISOString() });
  }

  if (action === 'finish-run') {
    const runIndex = assertInt(body.runIndex, 'runIndex', 0, 500);
    const durationSec = body.durationSec !== undefined ? assertInt(Math.round(Number(body.durationSec)), 'durationSec', 0, 86400) : undefined;
    const pre = (await recRef.get()).data() as BoardRecording | undefined;
    const path = pre?.runs?.[runIndex]?.storagePath;
    if (!path) throw notFound('No upload found for this run.');
    const [exists] = await boardBucket().file(path).exists();
    if (!exists) throw conflict('The audio upload did not finish. Please retry the upload.');
    const [metadata] = await boardBucket().file(path).getMetadata();
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { recording } = await loadBoth(tx);
      if (!recording) throw notFound('Recording not found.');
      const runs = [...recording.runs];
      runs[runIndex] = {
        ...runs[runIndex],
        uploadStatus: 'uploaded',
        endedAt: runs[runIndex].endedAt || Timestamp.now(),
        sizeBytes: Number(metadata.size || runs[runIndex].sizeBytes || 0),
        ...(durationSec !== undefined ? { durationSec } : {}),
      };
      const allDone = runs.every((r) => r.uploadStatus === 'uploaded');
      tx.update(recRef, { runs, status: allDone ? 'uploaded' : recording.status, ...touchFields(ctx.uid) });
      await audit.log({ action: 'recording.run.upload', targetCollection: 'lrs_board_recordings', targetId: meetingId, summary: `Run ${runIndex} uploaded${durationSec ? ` (${Math.round(durationSec / 60)} min)` : ''}.` });
      audit.flush();
    });
    return json(req, { uploaded: true });
  }

  if (action === 'mark-stopped') {
    // Stop marker when the browser ends a run (before upload), so a closed-session switch is reflected immediately.
    const runIndex = assertInt(body.runIndex, 'runIndex', 0, 500);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { recording } = await loadBoth(tx);
      if (!recording?.runs[runIndex]) throw notFound('Run not found.');
      const runs = [...recording.runs];
      if (runs[runIndex].uploadStatus === 'recording') runs[runIndex] = { ...runs[runIndex], uploadStatus: 'uploading', endedAt: Timestamp.now() };
      tx.update(recRef, { runs, ...touchFields(ctx.uid) });
      await audit.log({ action: 'recording.run.stop', targetCollection: 'lrs_board_recordings', targetId: meetingId, summary: `Run ${runIndex} stopped.` });
      audit.flush();
    });
    return json(req, { stopped: true });
  }

  if (action === 'closed-session') {
    const on = assertBoolean(body.on, 'on');
    const agendaItemId = assertOptionalString(body.agendaItemId, 'agendaItemId', 128);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { meeting, recording } = await loadBoth(tx);
      if (meeting.status !== 'in_progress') throw conflict('The meeting is not in progress.');
      const gaps = [...(recording?.closedSessionGaps || [])];
      const open = gaps.findIndex((g) => !g.endedAt);
      if (on) {
        if (open >= 0) throw conflict('Closed session is already on.');
        if (recording?.runs?.some((r) => r.uploadStatus === 'recording')) throw conflict('Stop the current recording before entering closed session.');
        gaps.push({ startedAt: Timestamp.now(), ...(agendaItemId ? { agendaItemId } : {}) });
      } else {
        if (open < 0) throw conflict('Closed session is not on.');
        gaps[open] = { ...gaps[open], endedAt: Timestamp.now() };
      }
      if (recording) tx.update(recRef, { closedSessionGaps: gaps, ...touchFields(ctx.uid) });
      else tx.create(recRef, { ...newAuditFields(orgId, ctx.uid), meetingId, runs: [], closedSessionGaps: gaps, status: 'uploaded' });
      await audit.log({ action: on ? 'meeting.closed_session.start' : 'meeting.closed_session.end', targetCollection: 'lrs_board_recordings', targetId: meetingId, summary: on ? 'Entered closed (executive) session — not recorded.' : 'Returned to open session.' });
      audit.flush();
    });
    return json(req, { closedSession: on });
  }

  throw badRequest('Unknown action.');
});
