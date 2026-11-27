import { assertDocId } from '../../src/shared/board/validate';
import type { BoardRecording } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { assemblyConfigured, submitTranscript } from '../lib/board/assemblyai';
import { getOrg } from '../lib/board/common';
import { boardBucket, boardDoc, newAuditFields, runBoardTransaction, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getClientMeta, json, notFound, publicBaseUrl, readJson } from '../lib/board/http';

/** POST /api/board-transcribe-start { meetingId } — submit every uploaded run to AssemblyAI (webhook delivery). */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
  const orgId = ctx.organizationId;
  const meetingId = assertDocId(body.meetingId, 'meetingId');
  const org = await getOrg(orgId);
  if (org.transcription?.enabled === false) throw conflict('Transcription is turned off in board settings.');
  if (!assemblyConfigured()) throw conflict('Transcription is not configured yet (ASSEMBLYAI_API_KEY / ASSEMBLYAI_WEBHOOK_SECRET missing). You can still write minutes manually.');

  const recSnap = await boardDoc('lrs_board_recordings', meetingId).get();
  if (!recSnap.exists || recSnap.get('organizationId') !== orgId) throw notFound('No recording for this meeting.');
  const recording = recSnap.data() as BoardRecording;
  if (recording.status === 'audio_deleted') throw conflict('Audio for this meeting has already been deleted.');
  if (!recording.runs.length) throw conflict('Nothing has been recorded or uploaded yet.');
  if (recording.runs.some((r) => r.uploadStatus !== 'uploaded')) throw conflict('Wait until every recording segment has finished uploading.');
  const pending = recording.runs.filter((r) => !r.assemblyTranscriptId || r.transcriptStatus === 'error');
  if (!pending.length) throw conflict('Transcription has already been requested.');

  const webhookUrl = `${publicBaseUrl()}/api/board-transcribe-webhook`;
  const submitted: Array<{ runIndex: number; id: string; model: string }> = [];
  for (const run of pending) {
    const [audioUrl] = await boardBucket().file(run.storagePath!).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 24 * 3600 * 1000 });
    const { id, speechModel } = await submitTranscript({ audioUrl, webhookUrl });
    submitted.push({ runIndex: run.runIndex, id, model: speechModel });
  }

  await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, actorFromContext(ctx, meta));
    const recRef = boardDoc('lrs_board_recordings', meetingId);
    const tRef = boardDoc('lrs_board_transcripts', meetingId);
    const [r, t] = await Promise.all([tx.get(recRef), tx.get(tRef)]);
    const runs = [...((r.data() as BoardRecording).runs || [])];
    for (const s of submitted) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { transcriptError: _prevError, ...rest } = runs[s.runIndex];
      runs[s.runIndex] = { ...rest, assemblyTranscriptId: s.id, transcriptStatus: 'queued' };
      tx.set(boardDoc('lrs_board_transcription_jobs', s.id), { organizationId: orgId, meetingId, runIndex: s.runIndex, createdAt: new Date() });
    }
    tx.update(recRef, { runs, status: 'transcribing', ...touchFields(ctx.uid) });
    if (!t.exists) {
      tx.create(tRef, {
        ...newAuditFields(orgId, ctx.uid),
        meetingId,
        recordingId: meetingId,
        status: 'processing',
        partCount: 0,
        segmentCount: 0,
        speakerMap: {},
        speakerSuggestions: {},
        lowConfidenceSegmentCount: 0,
        manualRedactionCount: 0,
        autoRedactionCount: 0,
        provider: 'assemblyai',
        speechModelUsed: submitted[0]?.model,
      });
    } else if (t.get('status') === 'redaction_approved') {
      throw conflict('The transcript was already approved.');
    } else {
      tx.update(tRef, { status: 'processing', ...touchFields(ctx.uid) });
    }
    await audit.log({ action: 'transcript.start', targetCollection: 'lrs_board_transcripts', targetId: meetingId, summary: `Transcription requested for ${submitted.length} recording segment(s).` });
    audit.flush();
  });
  return json(req, { submitted: submitted.length });
});
