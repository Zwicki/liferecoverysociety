import { assertBoolean, assertDocId, assertEnum, assertInt, assertNonEmptyString, assertRecord } from '../../src/shared/board/validate';
import type { BoardTranscript, BoardTranscriptPart, SensitiveTermEntry, TranscriptSegment } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { PART_SIZE } from '../lib/board/common';
import { boardCollection, boardDoc, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { redactText } from '../lib/board/redaction';
import { applySpeakerMap } from '../lib/board/speakerMapping';

const APPROVERS = ['admin', 'board_chair', 'secretary'] as const;
const REDACTION_CATEGORIES = ['NAME', 'HEALTH', 'INCIDENT', 'ADDRESS', 'PHONE', 'LEGAL', 'FINANCIAL', 'OTHER'] as const;

function partIdFor(meetingId: string, segmentId: string): string {
  const m = segmentId.match(/^r(\d+)-s(\d+)$/);
  if (!m) throw badRequest('Invalid segment id.');
  return `${meetingId}_redacted_${m[1]}_${Math.floor(Number(m[2]) / PART_SIZE)}`;
}

/** Transcript review (officers): speaker-map, redact, edit-text, reapply-redaction, approve-redaction, reopen. */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST' && req.method !== 'PATCH') throw badRequest('Use POST or PATCH.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: action === 'approve-redaction' ? APPROVERS : OFFICERS });
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;
  const meetingId = assertDocId(body.meetingId, 'meetingId');
  const tRef = boardDoc('lrs_board_transcripts', meetingId);
  const partsQuery = boardCollection('lrs_board_transcript_parts').where('organizationId', '==', orgId).where('meetingId', '==', meetingId);

  const loadHeader = async (tx: FirebaseFirestore.Transaction, requireEditable = true) => {
    const snap = await tx.get(tRef);
    if (!snap.exists || snap.get('organizationId') !== orgId) throw notFound('Transcript not found.');
    const t = snap.data() as BoardTranscript;
    if (requireEditable && t.status !== 'redacted_pending_review') {
      throw conflict(t.status === 'processing' ? 'The transcript is still processing.' : 'The transcript was already approved. Reopen it to make changes.');
    }
    return t;
  };

  if (action === 'speaker-map') {
    const raw = assertRecord(body.map, 'map');
    const map: Record<string, { uid?: string; name: string }> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!/^\d+:[A-Za-z0-9?]+$/.test(k)) throw badRequest('Invalid speaker key.');
      const r = assertRecord(v, 'speaker');
      map[k] = { name: assertNonEmptyString(r.name, 'speaker name', 120), ...(r.uid ? { uid: assertDocId(r.uid, 'uid') } : {}) };
    }
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      await loadHeader(tx);
      const parts = await tx.get(partsQuery);
      for (const p of parts.docs) {
        tx.update(p.ref, { segments: applySpeakerMap((p.data() as BoardTranscriptPart).segments, map), ...touchFields(ctx.uid) });
      }
      tx.update(tRef, { speakerMap: map, ...touchFields(ctx.uid) });
      await audit.log({ action: 'transcript.speaker_map', targetCollection: 'lrs_board_transcripts', targetId: meetingId, summary: `Speaker mapping updated (${Object.keys(map).length} speakers).` });
      audit.flush();
    });
    return json(req, { updated: true });
  }

  if (action === 'redact' || action === 'edit-text') {
    const segmentId = assertNonEmptyString(body.segmentId, 'segmentId', 40);
    const partRef = boardDoc('lrs_board_transcript_parts', partIdFor(meetingId, segmentId));
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const header = await loadHeader(tx);
      const [pSnap, termsSnap] = await Promise.all([tx.get(partRef), tx.get(boardDoc('lrs_board_sensitive_terms', orgId))]);
      if (!pSnap.exists || pSnap.get('organizationId') !== orgId) throw notFound('Transcript segment not found.');
      const segments = [...(pSnap.data() as BoardTranscriptPart).segments];
      const i = segments.findIndex((s) => s.id === segmentId);
      if (i < 0) throw notFound('Transcript segment not found.');
      const seg: TranscriptSegment = { ...segments[i], redactions: [...segments[i].redactions] };
      if (action === 'redact') {
        const start = assertInt(body.start, 'start', 0, 100000);
        const end = assertInt(body.end, 'end', 1, 100000);
        if (end <= start || end > seg.text.length) throw badRequest('Invalid selection.');
        const category = assertEnum(body.category ?? 'OTHER', 'category', REDACTION_CATEGORIES);
        seg.text = `${seg.text.slice(0, start)}[REDACTED-${category}]${seg.text.slice(end)}`;
        seg.redactions.push({ category, method: 'manual' });
      } else {
        const terms = ((termsSnap.exists ? termsSnap.get('terms') : []) || []) as SensitiveTermEntry[];
        const corrected = redactText(assertNonEmptyString(body.text, 'text', 10000), terms);
        seg.text = corrected.text;
        seg.redactions.push(...corrected.redactions);
        seg.lowConfidence = false;
      }
      segments[i] = seg;
      tx.update(partRef, { segments, ...touchFields(ctx.uid) });
      if (action === 'redact') tx.update(tRef, { manualRedactionCount: (header.manualRedactionCount || 0) + 1, ...touchFields(ctx.uid) });
      await audit.log({ action: `transcript.${action === 'redact' ? 'redact' : 'edit'}`, targetCollection: 'lrs_board_transcript_parts', targetId: segmentId, summary: action === 'redact' ? 'Manual redaction applied to a transcript segment.' : 'Transcript segment text corrected.' });
      audit.flush();
    });
    return json(req, { updated: true });
  }

  if (action === 'reapply-redaction') {
    const count = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      await loadHeader(tx);
      const [parts, termsSnap] = await Promise.all([tx.get(partsQuery), tx.get(boardDoc('lrs_board_sensitive_terms', orgId))]);
      const terms = ((termsSnap.exists ? termsSnap.get('terms') : []) || []) as SensitiveTermEntry[];
      let added = 0;
      for (const p of parts.docs) {
        const segments = (p.data() as BoardTranscriptPart).segments.map((s) => {
          const r = redactText(s.text, terms);
          added += r.redactions.length;
          return r.redactions.length ? { ...s, text: r.text, redactions: [...s.redactions, ...r.redactions] } : s;
        });
        tx.update(p.ref, { segments, ...touchFields(ctx.uid) });
      }
      await audit.log({ action: 'transcript.reapply_redaction', targetCollection: 'lrs_board_transcripts', targetId: meetingId, summary: `Automatic redaction re-applied (${added} new redactions).` });
      audit.flush();
      return added;
    });
    return json(req, { added: count });
  }

  if (action === 'approve-redaction') {
    if (assertBoolean(body.confirm, 'confirm') !== true) throw badRequest('Please confirm the redaction checklist.');
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      await loadHeader(tx);
      const parts = await tx.get(partsQuery);
      for (const p of parts.docs) tx.update(p.ref, { transcriptStatus: 'redaction_approved', ...touchFields(ctx.uid) });
      tx.update(tRef, { status: 'redaction_approved', redactionApprovedBy: ctx.uid, redactionApprovedAt: Timestamp.now(), ...touchFields(ctx.uid) });
      await audit.log({ action: 'transcript.redaction.approve', targetCollection: 'lrs_board_transcripts', targetId: meetingId, summary: 'Redacted transcript reviewed and approved for AI drafting.' });
      audit.flush();
    });
    return json(req, { approved: true });
  }

  if (action === 'reopen') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const t = await loadHeader(tx, false);
      if (t.status !== 'redaction_approved') throw conflict('The transcript is not approved.');
      const minutes = await tx.get(boardCollection('lrs_board_minutes').where('organizationId', '==', orgId).where('meetingId', '==', meetingId));
      if (minutes.docs.some((m) => !['ai_draft', 'superseded'].includes(m.get('status')))) throw conflict('Minutes are already in review; the transcript can no longer be reopened.');
      const parts = await tx.get(partsQuery);
      for (const p of parts.docs) tx.update(p.ref, { transcriptStatus: 'redacted_pending_review', ...touchFields(ctx.uid) });
      tx.update(tRef, { status: 'redacted_pending_review', ...touchFields(ctx.uid) });
      await audit.log({ action: 'transcript.reopen', targetCollection: 'lrs_board_transcripts', targetId: meetingId, summary: 'Transcript reopened for redaction changes.' });
      audit.flush();
    });
    return json(req, { reopened: true });
  }

  throw badRequest('Unknown action.');
});
