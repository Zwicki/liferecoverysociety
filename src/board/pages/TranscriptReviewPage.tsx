import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Eraser, Pencil, ShieldCheck, Sparkles, FileText, RefreshCw } from 'lucide-react';
import { boardAuth, BOARD_ORG_ID } from '../firebaseClient';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import type { BoardMeeting, BoardMinutes, BoardRecording, BoardTranscript, BoardTranscriptPart, TranscriptSegment } from '../../shared/board/types';
import { Alert, Badge, Button, Card, Field, inputCls, Modal, Spinner, useAction } from '../components/ui';

const CATEGORIES = ['NAME', 'HEALTH', 'INCIDENT', 'ADDRESS', 'PHONE', 'LEGAL', 'FINANCIAL', 'OTHER'];
const ms = (n: number) => `${Math.floor(n / 60000)}:${String(Math.floor((n % 60000) / 1000)).padStart(2, '0')}`;

/** Kick off the Netlify background function (returns 202 immediately). */
export async function startAiDraft(meetingId: string): Promise<void> {
  const token = await boardAuth.currentUser?.getIdToken();
  const res = await fetch('/.netlify/functions/board-minutes-draft-background', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ organizationId: BOARD_ORG_ID, meetingId }),
  });
  if (res.status !== 202 && !res.ok) throw new Error(`Could not start AI drafting (${res.status}).`);
}

export const TranscriptReviewPage: React.FC = () => {
  const { meetingId } = useParams();
  const nav = useNavigate();
  const { isOfficer, role, session } = useBoardSession();
  const meeting = useOrgDoc<BoardMeeting>('lrs_board_meetings', meetingId);
  const transcript = useOrgDoc<BoardTranscript>('lrs_board_transcripts', meetingId);
  const recording = useOrgDoc<BoardRecording>('lrs_board_recordings', isOfficer ? meetingId : null);
  const parts = useOrgCollection<BoardTranscriptPart>('lrs_board_transcript_parts', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId && transcript.data) });
  const minutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId) });
  const segments = useMemo(() => [...parts.data].sort((a, b) => a.partIndex - b.partIndex).flatMap((p) => p.segments), [parts.data]);
  const speakerKeys = useMemo(() => [...new Set(segments.map((s) => `${s.runIndex}:${s.speakerLabel}`))].sort(), [segments]);
  const [map, setMap] = useState<Record<string, { uid?: string; name: string }> | null>(null);
  const [sel, setSel] = useState<{ segmentId: string; start: number; end: number; text: string } | null>(null);
  const [category, setCategory] = useState('NAME');
  const [editSeg, setEditSeg] = useState<TranscriptSegment | null>(null);
  const [editText, setEditText] = useState('');
  const [checked, setChecked] = useState(false);
  const [draftStarted, setDraftStarted] = useState(false);
  const refs = useRef<Record<string, HTMLParagraphElement | null>>({});
  const act = useAction();

  if (!isOfficer) return <Alert kind="error">Only officers can review transcripts.</Alert>;
  if (meeting.loading || transcript.loading) return <Spinner />;
  if (!meeting.data) return <Alert kind="error">Meeting not found.</Alert>;
  const m = meeting.data;
  const t = transcript.data;
  const currentMap = map ?? t?.speakerMap ?? {};
  const canApprove = role === 'admin' || role === 'board_chair' || role === 'secretary';
  const editable = t?.status === 'redacted_pending_review';
  const liveMinutes = minutes.data.filter((x) => x.status !== 'superseded');

  const capture = (seg: TranscriptSegment) => {
    const el = refs.current[seg.id];
    const s = window.getSelection();
    if (!el || !s || s.rangeCount === 0 || s.isCollapsed) return;
    const r = s.getRangeAt(0);
    if (!el.contains(r.commonAncestorContainer)) return;
    const pre = r.cloneRange();
    pre.selectNodeContents(el);
    pre.setEnd(r.startContainer, r.startOffset);
    const start = pre.toString().length;
    const text = r.toString();
    if (text.trim()) setSel({ segmentId: seg.id, start, end: start + text.length, text });
  };

  return (
    <div className="space-y-4">
      <Link to={`/board/meetings/${meetingId}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> Meeting details</Link>
      <h1 className="text-2xl font-extrabold text-white">Transcript & redaction — {m.title}</h1>
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}

      {!t && (
        <Card title="Transcription">
          {!recording.data?.runs?.length ? <p className="text-sm text-slate-400">No recording yet. Record in the live console or upload an existing recording on the meeting page.</p> : (
            <>
              <p className="text-sm text-slate-300 mb-3">{recording.data.runs.length} recording segment(s). Private details (health, contact info, addresses) are automatically removed by the transcription service, and then your sensitive-terms list is applied.</p>
              {recording.data.runs.some((r) => r.uploadStatus !== 'uploaded') && <Alert kind="warning">Some segments have not finished uploading.</Alert>}
              <div className="flex gap-2 mt-3">
                <Button loading={act.busy} disabled={!session?.org?.transcription.enabled} onClick={() => act.run(() => boardFetch('board-transcribe-start', { body: { meetingId } }), 'Transcription started. This usually takes a few minutes; this page updates automatically.')}>Transcribe recording</Button>
                <Button variant="secondary" loading={act.busy} onClick={() => act.run(async () => { await boardFetch('board-minutes?action=create-manual', { body: { meetingId } }); nav(`/board/meetings/${meetingId}/minutes`); })}><FileText className="w-4 h-4" /> Skip — write minutes manually</Button>
              </div>
            </>
          )}
        </Card>
      )}

      {t?.status === 'processing' && (
        <Card title="Transcribing…">
          <Spinner label="The transcription service is processing the audio. This page updates automatically." />
          <ul className="text-xs text-slate-400 space-y-1">
            {recording.data?.runs.map((r) => <li key={r.runIndex}>Segment {r.runIndex}: {r.transcriptStatus || 'waiting'}{r.transcriptError ? ` — ${r.transcriptError}` : ''}</li>)}
          </ul>
          {recording.data?.runs.some((r) => r.transcriptStatus === 'error') && (
            <Button className="mt-3" variant="secondary" loading={act.busy} onClick={() => act.run(() => boardFetch('board-transcribe-start', { body: { meetingId } }), 'Retrying failed segments.')}>Retry failed segments</Button>
          )}
        </Card>
      )}

      {t && t.status !== 'processing' && (
        <>
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge color={t.status === 'redaction_approved' ? 'green' : 'amber'}>{t.status === 'redaction_approved' ? 'Redaction approved' : 'Awaiting redaction review'}</Badge>
            <Badge>{t.segmentCount} segments</Badge>
            <Badge color="purple">{t.autoRedactionCount} automatic redactions</Badge>
            <Badge color="blue">{t.manualRedactionCount} manual redactions</Badge>
            <Badge color={t.lowConfidenceSegmentCount ? 'red' : 'slate'}>{t.lowConfidenceSegmentCount} low-confidence</Badge>
          </div>

          {t.status === 'redaction_approved' && (
            <Card title="Next step: minutes">
              {liveMinutes.length > 0 ? (
                <Link to={`/board/meetings/${meetingId}/minutes`}><Button><FileText className="w-4 h-4" /> Open minutes (v{liveMinutes[0].versionNumber}, {liveMinutes[0].status.replace('_', ' ')})</Button></Link>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button loading={act.busy} disabled={!session?.org?.ai.enabled || draftStarted} onClick={() => act.run(async () => { await startAiDraft(meetingId!); setDraftStarted(true); }, 'AI drafting started. It usually takes 1–3 minutes; you will get a notification when it is ready.')}>
                    <Sparkles className="w-4 h-4" /> {draftStarted ? 'Drafting…' : 'Draft minutes with AI'}
                  </Button>
                  <Button variant="secondary" loading={act.busy} onClick={() => act.run(async () => { await boardFetch('board-minutes?action=create-manual', { body: { meetingId } }); nav(`/board/meetings/${meetingId}/minutes`); })}>Write minutes manually</Button>
                </div>
              )}
              {(m as BoardMeeting & { aiDraftError?: string }).aiDraftError && <div className="mt-3"><Alert kind="warning">Last AI attempt failed: {(m as BoardMeeting & { aiDraftError?: string }).aiDraftError}</Alert></div>}
              {liveMinutes.every((x) => ['ai_draft', 'in_review'].includes(x.status)) && (
                <Button variant="ghost" size="sm" className="mt-3" onClick={() => act.run(() => boardFetch('board-transcript?action=reopen', { body: { meetingId } }), 'Transcript reopened for changes.')}>Reopen transcript for more redaction</Button>
              )}
            </Card>
          )}

          {editable && (
            <Card title="1. Identify speakers">
              <p className="text-xs text-slate-400 mb-3">Suggestions come from roll call and introductions. Confirm who each voice is so motions and votes are attributed correctly.</p>
              <div className="grid sm:grid-cols-2 gap-2">
                {speakerKeys.map((k) => (
                  <div key={k} className="flex items-center gap-2">
                    <span className="text-xs text-slate-400 w-28">Segment {k.split(':')[0]} · Speaker {k.split(':')[1]}</span>
                    <select className={`${inputCls} py-1.5`} value={currentMap[k]?.uid || (currentMap[k] ? '__custom' : '')} onChange={(e) => {
                      const v = e.target.value;
                      const person = m.attendance.find((a) => a.uid === v);
                      const next = { ...currentMap };
                      if (!v) delete next[k];
                      else if (person) next[k] = { uid: person.uid, name: person.name };
                      else next[k] = { name: prompt('Name of this speaker (e.g. guest or staff):') || 'Guest' };
                      setMap(next);
                    }}>
                      <option value="">Unknown</option>
                      {m.attendance.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}
                      <option value="__custom">{currentMap[k] && !currentMap[k].uid ? currentMap[k].name : 'Other (guest/staff)…'}</option>
                    </select>
                  </div>
                ))}
              </div>
              <Button className="mt-3" size="sm" loading={act.busy} disabled={!map} onClick={() => act.run(async () => { await boardFetch('board-transcript?action=speaker-map', { method: 'PATCH', body: { meetingId, map: currentMap } }); setMap(null); }, 'Speakers saved.')}>Save speakers</Button>
            </Card>
          )}

          <Card
            title={editable ? '2. Review and redact' : 'Redacted transcript'}
            actions={editable && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => act.run(async () => { const r = await boardFetch<{ added: number }>('board-transcript?action=reapply-redaction', { body: { meetingId } }); act.setSuccess(`Re-applied sensitive terms: ${r.added} new redaction(s).`); })}><RefreshCw className="w-3.5 h-3.5" /> Re-apply sensitive terms</Button>
              </div>
            )}
          >
            {editable && (
              <div className="sticky top-14 z-10 bg-slate-900 pb-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-400">Select text in any line, then:</span>
                <select className={`${inputCls} w-auto py-1`} value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                <Button size="sm" variant="danger" disabled={!sel} loading={act.busy} onClick={() => sel && act.run(async () => { await boardFetch('board-transcript?action=redact', { method: 'PATCH', body: { meetingId, segmentId: sel.segmentId, start: sel.start, end: sel.end, category } }); setSel(null); })}><Eraser className="w-3.5 h-3.5" /> Redact selection</Button>
                {sel && <span className="text-slate-500 truncate max-w-[200px]">“{sel.text}”</span>}
              </div>
            )}
            {parts.loading ? <Spinner /> : (
              <div className="space-y-1 max-h-[70vh] overflow-y-auto pr-2">
                {segments.map((s) => (
                  <div key={s.id} className={`group flex gap-3 text-sm rounded px-2 py-1.5 ${s.lowConfidence ? 'bg-amber-950/30 border-l-2 border-amber-500' : ''}`}>
                    <span className="text-[11px] text-slate-500 w-12 shrink-0 pt-0.5">{ms(s.startMs)}</span>
                    <span className="text-xs font-semibold text-amber-300/90 w-28 shrink-0 pt-0.5 truncate" title={s.speakerName || `Speaker ${s.speakerLabel}`}>{s.speakerName || `Speaker ${s.runIndex}:${s.speakerLabel}`}</span>
                    <p ref={(el) => (refs.current[s.id] = el)} onMouseUp={() => editable && capture(s)} className="flex-1 text-slate-200 whitespace-pre-wrap">
                      {s.text.split(/(\[[A-Z_-]+\])/g).map((piece, i) => (/^\[[A-Z_-]+\]$/.test(piece) ? <mark key={i} className="bg-violet-500/25 text-violet-200 rounded px-0.5">{piece}</mark> : <React.Fragment key={i}>{piece}</React.Fragment>))}
                    </p>
                    {editable && <button className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-white" onClick={() => { setEditSeg(s); setEditText(s.text); }} aria-label="Correct text"><Pencil className="w-3.5 h-3.5" /></button>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {editable && canApprove && (
            <Card title="3. Approve for minutes drafting">
              <label className="flex items-start gap-2 text-sm text-slate-300">
                <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                I reviewed this transcript for resident or client names, health and treatment details, incident details, addresses, and phone numbers, and redacted anything private. Only this redacted text will be used to draft minutes.
              </label>
              <Button className="mt-3" disabled={!checked} loading={act.busy} onClick={() => act.run(() => boardFetch('board-transcript?action=approve-redaction', { body: { meetingId, confirm: true } }), 'Redacted transcript approved.')}><ShieldCheck className="w-4 h-4" /> Approve redacted transcript</Button>
            </Card>
          )}
        </>
      )}

      <Modal open={Boolean(editSeg)} title="Correct transcript text" onClose={() => setEditSeg(null)}>
        <div className="space-y-3">
          <Alert kind="info">Fix mis-heard words. Sensitive terms are re-redacted automatically when you save.</Alert>
          <Field label="Text"><textarea className={`${inputCls} h-32`} value={editText} onChange={(e) => setEditText(e.target.value)} /></Field>
          <Button loading={act.busy} onClick={() => editSeg && act.run(async () => { await boardFetch('board-transcript?action=edit-text', { method: 'PATCH', body: { meetingId, segmentId: editSeg.id, text: editText } }); setEditSeg(null); })}>Save correction</Button>
        </div>
      </Modal>
    </div>
  );
};
