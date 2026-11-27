import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowDown, ArrowUp, Lock, Mic, FileText, ScrollText, Send, Trash2, Upload, Plus } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import { AGENDA_ITEM_TYPES, type AgendaItemType } from '../../shared/board/constants';
import type { BoardAgendaItem, BoardMeeting, BoardMinutes, BoardRecording, BoardTranscript } from '../../shared/board/types';
import { Alert, Badge, Button, Card, Field, fmtDate, inputCls, Modal, Spinner, useAction } from '../components/ui';
import { MEETING_STATUS } from './MeetingsListPage';
import { uploadRun } from '../recorder/MeetingRecorder';

export const MeetingDetailPage: React.FC = () => {
  const { meetingId } = useParams();
  const { isOfficer } = useBoardSession();
  const meeting = useOrgDoc<BoardMeeting>('lrs_board_meetings', meetingId);
  const agenda = useOrgCollection<BoardAgendaItem>('lrs_board_agenda_items', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId) });
  const recording = useOrgDoc<BoardRecording>('lrs_board_recordings', isOfficer ? meetingId : null);
  const transcript = useOrgDoc<BoardTranscript>('lrs_board_transcripts', meetingId);
  const minutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId) });
  const items = useMemo(() => [...agenda.data].sort((a, b) => a.order - b.order), [agenda.data]);
  const [addOpen, setAddOpen] = useState(false);
  const [item, setItem] = useState({ title: '', itemType: 'new_business' as AgendaItemType, description: '', expectedMotionText: '' });
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const act = useAction();

  if (meeting.loading) return <Spinner />;
  if (!meeting.data) return <Alert kind="error">{meeting.error || 'Meeting not found.'}</Alert>;
  const m = meeting.data;
  const locked = ['minutes_approved', 'cancelled'].includes(m.status);
  const current = minutes.data.find((x) => x.id === m.currentMinutesId) || minutes.data.find((x) => x.status !== 'superseded');
  const move = (idx: number, dir: -1 | 1) => {
    const movable = items.filter((x) => x.itemType !== 'adjournment');
    const j = idx + dir;
    if (j < 0 || j >= movable.length) return;
    const ids = movable.map((x) => x.id);
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void act.run(() => boardFetch('board-agenda?action=reorder', { body: { meetingId, orderedIds: ids } }));
  };

  const uploadExistingFile = async (file: File) => {
    await act.run(async () => {
      const { runIndex } = await boardFetch<{ runIndex: number }>('board-recording?action=start-run', { body: { meetingId, source: 'uploaded_file' } });
      const contentType = file.type || 'audio/mp4';
      const { url } = await boardFetch<{ url: string }>('board-recording?action=upload-url', { body: { meetingId, runIndex, contentType, sizeBytes: file.size } });
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', url);
        xhr.setRequestHeader('Content-Type', contentType.split(';')[0]);
        xhr.upload.onprogress = (e) => e.lengthComputable && setUploadPct(Math.round((e.loaded / e.total) * 100));
        xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
        xhr.onerror = () => reject(new Error('Upload failed (network error).'));
        xhr.send(file);
      });
      await boardFetch('board-recording?action=finish-run', { body: { meetingId, runIndex } });
      setUploadPct(null);
    }, 'Recording uploaded.');
    setUploadPct(null);
  };

  return (
    <div className="space-y-4">
      <Link to="/board/meetings" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> All meetings</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white">{m.title}</h1>
          <p className="text-sm text-slate-400 mt-1">{fmtDate(m.scheduledStart as string, true)} · {m.meetingType}{m.location ? ` · ${m.location}` : ''}{m.isVirtual ? ' · virtual' : ''}</p>
        </div>
        <Badge color={MEETING_STATUS[m.status].color}>{MEETING_STATUS[m.status].label}</Badge>
      </div>
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}
      {(m as BoardMeeting & { aiDraftError?: string }).aiDraftError && isOfficer && m.status === 'adjourned' && (
        <Alert kind="warning">Last AI draft attempt failed: {(m as BoardMeeting & { aiDraftError?: string }).aiDraftError}</Alert>
      )}

      {isOfficer && (
        <Card title="Workflow">
          <div className="flex flex-wrap gap-2">
            {['scheduled', 'in_progress'].includes(m.status) && <Link to={`/board/meetings/${meetingId}/live`}><Button><Mic className="w-4 h-4" /> Open live meeting console</Button></Link>}
            {m.status === 'scheduled' && <Button variant="secondary" loading={act.busy} onClick={() => act.run(() => boardFetch('board-meetings?action=send-notice', { body: { meetingId } }), 'Meeting notice sent.')}><Send className="w-4 h-4" /> Send notice{m.noticeSentAt ? ' again' : ''}</Button>}
            {m.status === 'scheduled' && <Button variant="ghost" onClick={() => { if (confirm('Cancel this meeting?')) void act.run(() => boardFetch('board-meetings?action=cancel', { body: { meetingId } }), 'Meeting cancelled.'); }}>Cancel meeting</Button>}
            {!locked && m.status !== 'scheduled' && (
              <label className="inline-flex">
                <input type="file" accept="audio/*,video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => e.target.files?.[0] && void uploadExistingFile(e.target.files[0])} />
                <span className="inline-flex items-center gap-2 rounded-lg font-semibold px-3.5 py-2 text-sm bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer"><Upload className="w-4 h-4" /> Upload an existing recording</span>
              </label>
            )}
            {(transcript.data || recording.data?.runs?.length) && <Link to={`/board/meetings/${meetingId}/transcript`}><Button variant="secondary"><ScrollText className="w-4 h-4" /> Transcript & redaction</Button></Link>}
            {['adjourned', 'minutes_draft', 'minutes_in_review', 'minutes_approved'].includes(m.status) && <Link to={`/board/meetings/${meetingId}/minutes`}><Button variant="secondary"><FileText className="w-4 h-4" /> Minutes</Button></Link>}
          </div>
          {uploadPct !== null && <div className="mt-3 text-xs text-slate-400">Uploading… {uploadPct}%</div>}
          {recording.data && (
            <div className="mt-4 text-xs text-slate-400 space-y-1">
              <div>Recording: <Badge>{recording.data.status}</Badge> · {recording.data.runs.length} segment(s) · {recording.data.closedSessionGaps.length} closed session(s)</div>
              {recording.data.runs.filter((r) => r.uploadStatus !== 'uploaded').map((r) => (
                <div key={r.runIndex} className="flex items-center gap-2">
                  Segment {r.runIndex}: {r.uploadStatus}
                  {r.source === 'live' && r.uploadStatus !== 'recording' && <Button size="sm" variant="ghost" onClick={() => act.run(() => uploadRun(meetingId!, r.runIndex), 'Segment uploaded.')}>Retry upload from this device</Button>}
                </div>
              ))}
              {recording.data.audioDeletedAt && <div>Raw audio deleted {fmtDate(recording.data.audioDeletedAt as string)} per retention policy.</div>}
            </div>
          )}
        </Card>
      )}

      {!isOfficer && current && ['distributed', 'pending_approval', 'approved'].includes(current.status) && (
        <Link to={`/board/meetings/${meetingId}/minutes`}><Button><FileText className="w-4 h-4" /> View minutes</Button></Link>
      )}

      <Card title="Agenda" actions={isOfficer && !locked && <Button size="sm" onClick={() => setAddOpen(true)}><Plus className="w-3.5 h-3.5" /> Add item</Button>}>
        {agenda.loading ? <Spinner /> : (
          <ol className="space-y-2">
            {items.map((a, idx) => (
              <li key={a.id} className="flex items-start gap-3 bg-slate-950 border border-slate-800 rounded-lg p-3">
                <span className="text-slate-500 text-sm w-6">{idx + 1}.</span>
                <div className="flex-1">
                  <div className="text-sm text-white font-medium flex items-center gap-2">{a.title}{a.isClosedSession && <Badge color="red"><Lock className="w-3 h-3" /> Closed session — not recorded</Badge>}</div>
                  <div className="text-xs text-slate-500">{a.itemType.replace(/_/g, ' ')}{a.status !== 'pending' ? ` · ${a.status}` : ''}</div>
                  {a.description && <div className="text-xs text-slate-400 mt-1 whitespace-pre-wrap">{a.description}</div>}
                  {a.expectedMotionText && <div className="text-xs text-amber-300/80 mt-1">Proposed motion: {a.expectedMotionText}</div>}
                </div>
                {isOfficer && !locked && a.itemType !== 'adjournment' && (
                  <div className="flex items-center gap-1">
                    <button className="text-slate-500 hover:text-white" onClick={() => move(idx, -1)} aria-label="Move up"><ArrowUp className="w-4 h-4" /></button>
                    <button className="text-slate-500 hover:text-white" onClick={() => move(idx, 1)} aria-label="Move down"><ArrowDown className="w-4 h-4" /></button>
                    {!['call_to_order'].includes(a.itemType) && <button className="text-slate-500 hover:text-red-400" onClick={() => act.run(() => boardFetch('board-agenda?action=delete', { body: { meetingId, agendaItemId: a.id } }))} aria-label="Remove"><Trash2 className="w-4 h-4" /></button>}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card title="Attendance">
        <ul className="grid sm:grid-cols-2 gap-1 text-sm">
          {(m.attendance || []).map((a) => (
            <li key={a.uid} className="flex items-center justify-between bg-slate-950 rounded px-3 py-1.5">
              <span className="text-slate-200">{a.name}{!a.isVotingMember && <span className="text-slate-500 text-xs"> (non-voting)</span>}</span>
              <span className={`text-xs ${a.status === 'present' ? (a.departedAt ? 'text-amber-400' : 'text-emerald-400') : 'text-slate-500'}`}>{a.status === 'present' && a.departedAt ? 'departed' : a.status}{a.attendedVia && a.attendedVia !== 'in_person' ? ` (${a.attendedVia})` : ''}</span>
            </li>
          ))}
        </ul>
        {m.quorumSnapshot && <p className="text-xs text-slate-400 mt-3">At call to order: {m.quorumSnapshot.presentVoting} of {m.seatedVotingCount} voting directors present; quorum {m.quorumSnapshot.met ? 'met' : 'NOT met'} ({m.quorumSnapshot.required} required).</p>}
      </Card>

      <Modal open={addOpen} title="Add agenda item" onClose={() => setAddOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            await boardFetch('board-agenda?action=create', { body: { meetingId, ...item } });
            setAddOpen(false);
            setItem({ title: '', itemType: 'new_business', description: '', expectedMotionText: '' });
          });
        }}>
          <Field label="Title"><input className={inputCls} required value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} /></Field>
          <Field label="Type">
            <select className={inputCls} value={item.itemType} onChange={(e) => setItem({ ...item, itemType: e.target.value as AgendaItemType })}>
              {AGENDA_ITEM_TYPES.filter((t) => !['call_to_order', 'adjournment'].includes(t)).map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
          </Field>
          {item.itemType === 'executive_session' && <Alert kind="info">Executive-session items are never recorded or summarized by AI. Minutes will only note that the board met in executive session.</Alert>}
          <Field label="Description (optional)"><textarea className={`${inputCls} h-20`} value={item.description} onChange={(e) => setItem({ ...item, description: e.target.value })} /></Field>
          <Field label="Proposed motion text (optional)"><input className={inputCls} value={item.expectedMotionText} onChange={(e) => setItem({ ...item, expectedMotionText: e.target.value })} /></Field>
          <Button type="submit" loading={act.busy}>Add</Button>
        </form>
      </Modal>
    </div>
  );
};
