import type { BoardMeeting, BoardRecording, SensitiveTermEntry, TranscriptSegment } from '../../src/shared/board/types';
import { toMillis } from '../../src/shared/board/quorum';
import { openAudit, SYSTEM_ACTOR } from '../lib/board/audit';
import { deleteTranscript, getTranscript } from '../lib/board/assemblyai';
import { chunk, PART_SIZE } from '../lib/board/common';
import { boardDoc, newAuditFields, runBoardTransaction, touchFields } from '../lib/board/firebaseAdmin';
import { suggestSpeakerMap, utterancesToSegments } from '../lib/board/speakerMapping';

/**
 * POST /api/board-transcribe-webhook — called by AssemblyAI when a transcript finishes.
 * Auth: shared secret header X-Board-Webhook-Secret. Stores ONLY redacted text, then deletes the transcript at AssemblyAI.
 */
export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = (process.env.ASSEMBLYAI_WEBHOOK_SECRET || '').trim();
  if (!secret || req.headers.get('x-board-webhook-secret') !== secret) return new Response('Unauthorized', { status: 401 });

  let payload: { transcript_id?: string; status?: string };
  try {
    payload = await req.json();
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  const transcriptId = String(payload.transcript_id || '');
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(transcriptId)) return new Response('Bad request', { status: 400 });

  const jobSnap = await boardDoc('lrs_board_transcription_jobs', transcriptId).get();
  if (!jobSnap.exists) return new Response('Unknown job', { status: 200 });
  const { organizationId: orgId, meetingId, runIndex } = jobSnap.data() as { organizationId: string; meetingId: string; runIndex: number };

  try {
    const t = await getTranscript(transcriptId);
    if (t.status !== 'completed' && t.status !== 'error') return new Response('Not finished', { status: 200 });

    const [meetingSnap, recSnap, termsSnap] = await Promise.all([
      boardDoc('lrs_board_meetings', meetingId).get(),
      boardDoc('lrs_board_recordings', meetingId).get(),
      boardDoc('lrs_board_sensitive_terms', orgId).get(),
    ]);
    const meeting = meetingSnap.data() as BoardMeeting;
    const recording = recSnap.data() as BoardRecording;
    const run = recording.runs[runIndex];
    const terms = ((termsSnap.exists ? termsSnap.get('terms') : []) || []) as SensitiveTermEntry[];

    let segments: TranscriptSegment[] = [];
    if (t.status === 'completed') {
      const called = toMillis(meeting.calledToOrderAt);
      const started = toMillis(run.startedAt);
      const offset = run.source === 'live' && called !== null && started !== null ? Math.max(0, started - called) : 0;
      segments = utterancesToSegments({ utterances: t.utterances || [], runIndex, runOffsetMs: offset, terms });
      // Write parts (redacted text only)
      const parts = chunk(segments, PART_SIZE);
      for (let i = 0; i < parts.length; i++) {
        await boardDoc('lrs_board_transcript_parts', `${meetingId}_redacted_${runIndex}_${i}`).set({
          ...newAuditFields(orgId, 'system'),
          meetingId,
          kind: 'redacted',
          partIndex: runIndex * 1000 + i,
          runIndex,
          transcriptStatus: 'redacted_pending_review',
          segments: parts[i],
        });
      }
    }

    const suggestions = suggestSpeakerMap(segments, meeting.attendance || []);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, SYSTEM_ACTOR);
      const recRef = boardDoc('lrs_board_recordings', meetingId);
      const tRef = boardDoc('lrs_board_transcripts', meetingId);
      const [r, tr] = await Promise.all([tx.get(recRef), tx.get(tRef)]);
      const runs = [...((r.data() as BoardRecording).runs || [])];
      runs[runIndex] = {
        ...runs[runIndex],
        transcriptStatus: t.status === 'completed' ? 'completed' : 'error',
        ...(t.status === 'error' ? { transcriptError: String(t.error || 'Transcription failed').slice(0, 300) } : {}),
      };
      const allDone = runs.every((x) => x.transcriptStatus === 'completed' || x.transcriptStatus === 'error');
      const anyError = runs.some((x) => x.transcriptStatus === 'error');
      tx.update(recRef, { runs, status: allDone ? (anyError ? 'failed' : 'transcribed') : 'transcribing', ...touchFields('system') });

      const prev = tr.data() || {};
      const lowConf = segments.filter((s) => s.lowConfidence).length;
      const autoRed = segments.reduce((n, s) => n + s.redactions.length, 0);
      const mergedSuggestions = { ...(prev.speakerSuggestions || {}), ...suggestions };
      tx.set(
        tRef,
        {
          ...(tr.exists ? {} : newAuditFields(orgId, 'system')),
          organizationId: orgId,
          meetingId,
          recordingId: meetingId,
          provider: 'assemblyai',
          status: allDone && !anyError ? 'redacted_pending_review' : prev.status || 'processing',
          segmentCount: (prev.segmentCount || 0) + segments.length,
          partCount: (prev.partCount || 0) + Math.ceil(segments.length / PART_SIZE),
          lowConfidenceSegmentCount: (prev.lowConfidenceSegmentCount || 0) + lowConf,
          autoRedactionCount: (prev.autoRedactionCount || 0) + autoRed,
          manualRedactionCount: prev.manualRedactionCount || 0,
          speakerSuggestions: mergedSuggestions,
          speakerMap: { ...mergedSuggestions, ...(prev.speakerMap || {}) },
          ...touchFields('system'),
        },
        { merge: true }
      );
      await audit.log({
        action: t.status === 'completed' ? 'transcript.run.completed' : 'transcript.run.error',
        targetCollection: 'lrs_board_transcripts',
        targetId: meetingId,
        summary: t.status === 'completed'
          ? `Run ${runIndex} transcribed: ${segments.length} segments, ${autoRed} automatic redactions, ${lowConf} low-confidence.`
          : `Run ${runIndex} transcription failed.`,
      });
      audit.flush();
    });

    // Remove the transcript from the vendor now that the redacted copy is stored.
    await deleteTranscript(transcriptId);
    return new Response('OK', { status: 200 });
  } catch (err) {
    console.error('[board] webhook processing failed:', err instanceof Error ? err.message : err);
    return new Response('Error', { status: 500 }); // AssemblyAI will retry
  }
};
