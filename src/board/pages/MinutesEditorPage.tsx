import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, CheckCircle2, Printer, Send, MessageSquare, Plus, Trash2, Sparkles, Lock } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import { renderMinutesMarkdown } from '../../shared/board/renderMinutes';
import type { BoardMeeting, BoardMinutes, BoardTranscriptPart, MinutesComment, MinutesDraft, MotionSuggestion, MinutesFlag } from '../../shared/board/types';
import type { VoteChoice } from '../../shared/board/constants';
import { SimpleMarkdown } from '../../components/common/SimpleMarkdown';
import { Alert, Badge, Button, Card, Field, fmtDate, inputCls, Modal, Spinner, useAction } from '../components/ui';
import { startAiDraft } from './TranscriptReviewPage';

const STATUS_LABEL: Record<BoardMinutes['status'], string> = {
  ai_draft: 'AI draft — officers only',
  in_review: 'Officer review',
  distributed: 'Out for member review',
  pending_approval: 'Ready for approval at next meeting',
  approved: 'Approved (locked)',
  superseded: 'Superseded',
};
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export const MinutesEditorPage: React.FC = () => {
  const { meetingId } = useParams();
  const { isOfficer, session } = useBoardSession();
  const meeting = useOrgDoc<BoardMeeting>('lrs_board_meetings', meetingId);
  const allMinutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId) });
  const current = useMemo(() => {
    const live = allMinutes.data.filter((x) => x.status !== 'superseded');
    return live.find((x) => x.id === meeting.data?.currentMinutesId) || live.sort((a, b) => b.versionNumber - a.versionNumber)[0] || null;
  }, [allMinutes.data, meeting.data?.currentMinutesId]);
  const comments = useOrgCollection<MinutesComment>('lrs_board_minutes_comments', { filters: [['minutesId', current?.id || '__none__']], enabled: Boolean(current) });
  const parts = useOrgCollection<BoardTranscriptPart>('lrs_board_transcript_parts', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId && isOfficer) });
  const segById = useMemo(() => new Map(parts.data.flatMap((p) => p.segments).map((s) => [s.id, s])), [parts.data]);
  const [draft, setDraft] = useState<MinutesDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [comment, setComment] = useState('');
  const [flagFocus, setFlagFocus] = useState<MinutesFlag | null>(null);
  const [confirmSug, setConfirmSug] = useState<MotionSuggestion | null>(null);
  const [sugForm, setSugForm] = useState<{ text: string; movedByUid: string; secondedByUid: string; voteMethod: 'voice' | 'roll_call'; votes: Record<string, VoteChoice | ''> }>({ text: '', movedByUid: '', secondedByUid: '', voteMethod: 'voice', votes: {} });
  const act = useAction();

  useEffect(() => {
    if (current && !dirty) setDraft(current.body);
  }, [current, dirty]);

  if (meeting.loading || allMinutes.loading) return <Spinner />;
  if (!meeting.data) return <Alert kind="error">Meeting not found.</Alert>;
  const m = meeting.data;

  if (!current || !draft) {
    return (
      <div className="space-y-4">
        <Link to={`/board/meetings/${meetingId}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> Meeting details</Link>
        <Card title="No minutes yet">
          {act.error && <Alert kind="error">{act.error}</Alert>}
          {isOfficer ? (
            <div className="flex flex-wrap gap-2">
              <Link to={`/board/meetings/${meetingId}/transcript`}><Button variant="secondary">Go to transcript</Button></Link>
              <Button loading={act.busy} onClick={() => act.run(() => boardFetch('board-minutes?action=create-manual', { body: { meetingId } }))}>Write minutes manually</Button>
            </div>
          ) : <p className="text-sm text-slate-400">Minutes will appear here once the secretary distributes them.</p>}
          {(m as BoardMeeting & { aiDraftError?: string }).aiDraftError && <div className="mt-3"><Alert kind="warning">AI draft failed: {(m as BoardMeeting & { aiDraftError?: string }).aiDraftError}</Alert></div>}
        </Card>
      </div>
    );
  }

  const editable = isOfficer && ['ai_draft', 'in_review', 'distributed', 'pending_approval'].includes(current.status);
  const upd = (patch: Partial<MinutesDraft>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
  };
  const openFlags = current.flags.filter((f) => !f.resolved).sort((a, b) => (a.severity === 'blocker' ? -1 : b.severity === 'blocker' ? 1 : 0));
  const blockers = openFlags.filter((f) => f.severity === 'blocker');
  const nameToUid = (name: string | null) => m.attendance.find((a) => name && a.name.toLowerCase().includes(name.toLowerCase().split(' ')[0]))?.uid || '';
  const preview = renderMinutesMarkdown(draft, { public: false });

  const save = () => act.run(async () => {
    const r = await boardFetch<{ minutesId: string; newVersion: boolean }>('board-minutes?action=edit', { method: 'PATCH', body: { minutesId: current.id, body: draft } });
    setDirty(false);
    if (r.newVersion) act.setSuccess('Saved as a new version. Redistribute it to members when ready.');
  }, 'Minutes saved.');

  return (
    <div className="space-y-4">
      <Link to={`/board/meetings/${meetingId}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white print:hidden"><ArrowLeft className="w-3.5 h-3.5" /> Meeting details</Link>
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-extrabold text-white">Minutes — {m.title}</h1>
          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
            <Badge color={current.status === 'approved' ? 'green' : current.status === 'distributed' ? 'purple' : 'amber'}>{STATUS_LABEL[current.status]}</Badge>
            <span className="text-slate-500">Version {current.versionNumber}</span>
            {current.ai && <Badge color="purple"><Sparkles className="w-3 h-3" /> AI-assisted ({current.ai.model})</Badge>}
            {current.reviewDeadline && current.status === 'distributed' && <span className="text-slate-400">Comments due {fmtDate(current.reviewDeadline as string)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setView(view === 'edit' ? 'preview' : 'edit')}>{view === 'edit' ? 'Preview' : 'Edit'}</Button>
          <Button variant="ghost" onClick={() => window.print()}><Printer className="w-4 h-4" /> Print / PDF</Button>
          {editable && dirty && <Button loading={act.busy} onClick={save}>Save changes</Button>}
          {isOfficer && ['ai_draft', 'in_review'].includes(current.status) && (
            <Button variant="success" loading={act.busy} disabled={dirty || blockers.length > 0} title={blockers.length ? 'Resolve blocking issues first' : ''} onClick={() => act.run(() => boardFetch('board-minutes?action=distribute', { body: { minutesId: current.id } }), 'Draft distributed to all members.')}><Send className="w-4 h-4" /> Distribute to board</Button>
          )}
          {isOfficer && current.status === 'distributed' && <Button variant="secondary" loading={act.busy} onClick={() => act.run(() => boardFetch('board-minutes?action=mark-pending-approval', { body: { minutesId: current.id } }), 'Marked ready for approval at the next meeting.')}>Ready for approval</Button>}
          {isOfficer && current.status === 'ai_draft' && session?.org?.ai.enabled && <Button variant="ghost" loading={act.busy} onClick={() => act.run(() => startAiDraft(meetingId!), 'Regenerating the AI draft…')}>Regenerate AI draft</Button>}
        </div>
      </div>

      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}
      {current.status === 'approved' && current.approval && (
        <Alert kind="success"><Lock className="inline w-3.5 h-3.5" /> Approved {fmtDate(current.approval.approvedAt as string)}{current.approval.approvedByMotionId ? ' by motion' : ''}. Fingerprint {current.approval.sha256.slice(0, 16)}… These minutes can no longer be changed.{current.isPublished ? ' Published on the transparency page.' : ''}</Alert>
      )}
      {current.status === 'pending_approval' && <Alert kind="info">To approve, add an "Approve minutes" motion at the next meeting (Live console → agenda item "Approval of minutes").</Alert>}

      <div className="grid lg:grid-cols-[1fr_340px] gap-4">
        <div className="space-y-4 print:col-span-2">
          {view === 'preview' || !editable ? (
            <Card><SimpleMarkdown text={preview} className="text-slate-200 text-sm leading-relaxed font-serif print:text-black" /></Card>
          ) : (
            <>
              <Card title="Call to order, attendance & quorum">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Called to order at"><input className={inputCls} value={draft.callToOrder.time || ''} onChange={(e) => upd({ callToOrder: { ...draft.callToOrder, time: e.target.value || null } })} /></Field>
                  <Field label="Presiding"><input className={inputCls} value={draft.callToOrder.presidingName || ''} onChange={(e) => upd({ callToOrder: { ...draft.callToOrder, presidingName: e.target.value || null } })} /></Field>
                  <Field label="Present (comma-separated)"><input className={inputCls} value={draft.attendance.present.join(', ')} onChange={(e) => upd({ attendance: { ...draft.attendance, present: list(e.target.value) } })} /></Field>
                  <Field label="Absent"><input className={inputCls} value={draft.attendance.absent.join(', ')} onChange={(e) => upd({ attendance: { ...draft.attendance, absent: list(e.target.value) } })} /></Field>
                  <Field label="Excused"><input className={inputCls} value={draft.attendance.excused.join(', ')} onChange={(e) => upd({ attendance: { ...draft.attendance, excused: list(e.target.value) } })} /></Field>
                  <Field label="Guests"><input className={inputCls} value={draft.attendance.guests.join(', ')} onChange={(e) => upd({ attendance: { ...draft.attendance, guests: list(e.target.value) } })} /></Field>
                </div>
                <Field label="Quorum statement"><input className={`${inputCls} mt-3`} value={draft.quorum.statement} onChange={(e) => upd({ quorum: { ...draft.quorum, statement: e.target.value } })} /></Field>
              </Card>

              <Card title="Business (one section per agenda item)" actions={<Button size="sm" variant="secondary" onClick={() => upd({ sections: [...draft.sections, { agendaItemId: '', heading: 'New item', discussionSummary: '', sourceSegmentIds: [] }] })}><Plus className="w-3.5 h-3.5" /> Section</Button>}>
                <div className="space-y-3">
                  {draft.sections.map((s, i) => (
                    <div key={i} className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-2">
                      <div className="flex gap-2">
                        <input className={inputCls} value={s.heading} onChange={(e) => upd({ sections: draft.sections.map((x, j) => (j === i ? { ...x, heading: e.target.value } : x)) })} />
                        <button className="text-slate-500 hover:text-red-400" onClick={() => upd({ sections: draft.sections.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="w-4 h-4" /></button>
                      </div>
                      <textarea className={`${inputCls} h-24`} value={s.discussionSummary} onChange={(e) => upd({ sections: draft.sections.map((x, j) => (j === i ? { ...x, discussionSummary: e.target.value } : x)) })} />
                    </div>
                  ))}
                </div>
              </Card>

              <Card title="Motions & votes" actions={<Button size="sm" variant="secondary" onClick={() => upd({ motions: [...draft.motions, { text: '', movedBy: null, secondedBy: null, voteMethod: 'voice', result: 'passed', counts: null, sourceSegmentIds: [] }] })}><Plus className="w-3.5 h-3.5" /> Motion</Button>}>
                <div className="space-y-3">
                  {draft.motions.map((mo, i) => {
                    const set = (p: Partial<typeof mo>) => upd({ motions: draft.motions.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                    return (
                      <div key={i} className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-2">
                        <div className="flex gap-2">
                          <textarea className={`${inputCls} h-16`} value={mo.text} onChange={(e) => set({ text: e.target.value })} />
                          <button className="text-slate-500 hover:text-red-400" onClick={() => upd({ motions: draft.motions.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="w-4 h-4" /></button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <input className={inputCls} placeholder="Moved by" value={mo.movedBy || ''} onChange={(e) => set({ movedBy: e.target.value || null })} />
                          <input className={inputCls} placeholder="Seconded by" value={mo.secondedBy || ''} onChange={(e) => set({ secondedBy: e.target.value || null })} />
                          <select className={inputCls} value={mo.voteMethod} onChange={(e) => set({ voteMethod: e.target.value as typeof mo.voteMethod })}>{['voice', 'roll_call', 'electronic_in_meeting', 'unknown'].map((v) => <option key={v} value={v}>{v.replace(/_/g, ' ')}</option>)}</select>
                          <select className={inputCls} value={mo.result} onChange={(e) => set({ result: e.target.value as typeof mo.result })}>{['passed', 'failed', 'withdrawn', 'tabled', 'unclear'].map((v) => <option key={v}>{v}</option>)}</select>
                        </div>
                        <div className="grid grid-cols-4 gap-2 text-xs">
                          {(['aye', 'nay', 'abstain', 'recused'] as const).map((k) => (
                            <label key={k} className="flex items-center gap-1 text-slate-400">{k}<input type="number" min={0} className={`${inputCls} py-1`} value={mo.counts?.[k] ?? ''} onChange={(e) => set({ counts: { aye: 0, nay: 0, abstain: 0, recused: 0, ...(mo.counts || {}), [k]: Number(e.target.value) } })} /></label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card title="Action items" actions={<Button size="sm" variant="secondary" onClick={() => upd({ actionItems: [...draft.actionItems, { description: '', ownerName: null, dueDate: null, sourceSegmentIds: [] }] })}><Plus className="w-3.5 h-3.5" /> Action item</Button>}>
                <div className="space-y-2">
                  {draft.actionItems.map((a, i) => (
                    <div key={i} className="grid grid-cols-[1fr_160px_130px_24px] gap-2">
                      <input className={inputCls} placeholder="Task" value={a.description} onChange={(e) => upd({ actionItems: draft.actionItems.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} />
                      <input className={inputCls} placeholder="Owner" value={a.ownerName || ''} onChange={(e) => upd({ actionItems: draft.actionItems.map((x, j) => (j === i ? { ...x, ownerName: e.target.value || null } : x)) })} />
                      <input className={inputCls} placeholder="Due" value={a.dueDate || ''} onChange={(e) => upd({ actionItems: draft.actionItems.map((x, j) => (j === i ? { ...x, dueDate: e.target.value || null } : x)) })} />
                      <button className="text-slate-500 hover:text-red-400" onClick={() => upd({ actionItems: draft.actionItems.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  ))}
                </div>
              </Card>

              <Card title="Executive session & adjournment">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="text-sm text-slate-300">{draft.executiveSessions.length} executive session note(s)</span>
                  <Button size="sm" variant="ghost" onClick={() => upd({ executiveSessions: [...draft.executiveSessions, { statement: 'The Board met in executive session. No minutes of the executive session were recorded.' }] })}>Add note</Button>
                  {draft.executiveSessions.length > 0 && <Button size="sm" variant="ghost" onClick={() => upd({ executiveSessions: draft.executiveSessions.slice(0, -1) })}>Remove last</Button>}
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <Field label="Adjourned at"><input className={inputCls} value={draft.adjournment.time || ''} onChange={(e) => upd({ adjournment: { ...draft.adjournment, time: e.target.value || null } })} /></Field>
                  <Field label="Motion to adjourn by"><input className={inputCls} value={draft.adjournment.movedBy || ''} onChange={(e) => upd({ adjournment: { ...draft.adjournment, movedBy: e.target.value || null } })} /></Field>
                  <Field label="Next meeting"><input className={inputCls} value={draft.nextMeeting || ''} onChange={(e) => upd({ nextMeeting: e.target.value || null })} /></Field>
                </div>
              </Card>
            </>
          )}
        </div>

        <div className="space-y-4 print:hidden">
          {isOfficer && (
            <Card title={<span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-400" /> Issues to review ({openFlags.length})</span>}>
              {openFlags.length === 0 ? <p className="text-xs text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> No open issues.</p> : (
                <ul className="space-y-2">
                  {openFlags.map((f) => (
                    <li key={f.id} className={`text-xs rounded-lg p-2.5 border ${f.severity === 'blocker' ? 'border-red-700 bg-red-950/40' : f.severity === 'warning' ? 'border-amber-700/60 bg-amber-950/20' : 'border-slate-700 bg-slate-950'}`}>
                      <div className="flex items-center justify-between gap-2"><Badge color={f.severity === 'blocker' ? 'red' : f.severity === 'warning' ? 'amber' : 'slate'}>{f.severity}</Badge><span className="text-slate-500">{f.type.replace(/_/g, ' ')}</span></div>
                      <p className="text-slate-200 mt-1.5">{f.message}</p>
                      {f.suggestedFix && <p className="text-slate-400 mt-1">Suggested: {f.suggestedFix}</p>}
                      <div className="flex gap-1 mt-2">
                        {f.sourceSegmentIds.length > 0 && <Button size="sm" variant="ghost" onClick={() => setFlagFocus(f)}>Show transcript</Button>}
                        {editable && <Button size="sm" variant="secondary" onClick={() => { const note = prompt('How was this resolved?'); if (note) void act.run(() => boardFetch('board-minutes?action=resolve-flag', { body: { minutesId: current.id, flagId: f.id, resolutionNote: note } })); }}>Resolve</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {isOfficer && current.motionSuggestions?.length > 0 && (
            <Card title={<span className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-violet-400" /> AI-detected motions</span>}>
              <p className="text-[11px] text-slate-500 mb-2">Suggestions only. Confirm each one to add it to the official voting record.</p>
              <ul className="space-y-2">
                {current.motionSuggestions.map((s) => (
                  <li key={s.tempId} className="text-xs bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                    <div className="text-slate-200">{s.text}</div>
                    <div className="text-slate-500 mt-1">Moved: {s.movedBy || '?'} · Second: {s.secondedBy || 'none'} · {s.declaredResult} · confidence {Math.round(s.confidence * 100)}%</div>
                    {s.ambiguities.length > 0 && <div className="text-amber-300/80 mt-1">⚠ {s.ambiguities.join('; ')}</div>}
                    {s.confirmedMotionId ? <Badge color="green">Recorded</Badge> : ['adjourned', 'minutes_draft', 'minutes_in_review'].includes(m.status) && s.declaredResult !== 'died_no_second' && (
                      <Button size="sm" className="mt-2" variant="secondary" onClick={() => {
                        const votes: Record<string, VoteChoice | ''> = {};
                        for (const a of m.attendance.filter((x) => x.status === 'present' && x.isVotingMember)) {
                          const nm = a.name.toLowerCase();
                          const has = (arr?: string[]) => arr?.some((n) => nm.includes(n.toLowerCase().split(' ')[0]));
                          votes[a.uid] = has(s.votes?.nay) ? 'nay' : has(s.votes?.abstain) ? 'abstain' : s.votes?.recused?.some((r) => nm.includes(r.name.toLowerCase().split(' ')[0])) ? 'recuse' : s.declaredResult === 'passed' ? 'aye' : '';
                        }
                        setSugForm({ text: s.text, movedByUid: nameToUid(s.movedBy), secondedByUid: nameToUid(s.secondedBy), voteMethod: s.voteMethod === 'roll_call' ? 'roll_call' : 'voice', votes });
                        setConfirmSug(s);
                      }}>Confirm as motion record</Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title={<span className="flex items-center gap-2"><MessageSquare className="w-4 h-4 text-amber-400" /> Comments ({comments.data.length})</span>}>
            <ul className="space-y-2 mb-3 max-h-80 overflow-y-auto">
              {comments.data.map((c) => (
                <li key={c.id} className={`text-xs bg-slate-950 rounded p-2 ${c.status === 'resolved' ? 'opacity-50' : ''}`}>
                  <div className="text-slate-300 font-semibold">{c.authorName} <span className="text-slate-600 font-normal">{fmtDate(c.createdAt as string, true)}</span></div>
                  <div className="text-slate-200 mt-0.5 whitespace-pre-wrap">{c.text}</div>
                  {isOfficer && c.status === 'open' && <button className="text-amber-400 mt-1" onClick={() => act.run(() => boardFetch('board-minutes?action=resolve-comment', { body: { minutesId: current.id, commentId: c.id } }))}>Mark resolved</button>}
                </li>
              ))}
            </ul>
            {['distributed', 'pending_approval', 'in_review', 'ai_draft'].includes(current.status) && (
              <div className="space-y-2">
                <textarea className={`${inputCls} h-20`} placeholder="Suggest a correction or comment…" value={comment} onChange={(e) => setComment(e.target.value)} />
                <Button size="sm" disabled={!comment.trim()} loading={act.busy} onClick={() => act.run(async () => { await boardFetch('board-minutes?action=comment', { body: { minutesId: current.id, text: comment } }); setComment(''); })}>Post comment</Button>
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal open={Boolean(flagFocus)} title="Transcript passages" onClose={() => setFlagFocus(null)} wide>
        <ul className="space-y-2 text-sm">
          {flagFocus?.sourceSegmentIds.map((id) => {
            const s = segById.get(id);
            return <li key={id} className="bg-slate-950 rounded p-2"><span className="text-amber-300 text-xs font-semibold">{s?.speakerName || s?.speakerLabel || id}</span> <span className="text-slate-200">{s?.text || '(segment not found)'}</span></li>;
          })}
        </ul>
      </Modal>

      <Modal open={Boolean(confirmSug)} title="Confirm motion into the official record" onClose={() => setConfirmSug(null)} wide>
        {confirmSug && (
          <div className="space-y-3">
            <Alert kind="warning">Check every field against the meeting. This creates a permanent motion and vote record.</Alert>
            <Field label="Motion text"><textarea className={`${inputCls} h-20`} value={sugForm.text} onChange={(e) => setSugForm({ ...sugForm, text: e.target.value })} /></Field>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Moved by"><select className={inputCls} value={sugForm.movedByUid} onChange={(e) => setSugForm({ ...sugForm, movedByUid: e.target.value })}><option value="">Select…</option>{m.attendance.filter((a) => a.status === 'present').map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</select></Field>
              <Field label="Seconded by"><select className={inputCls} value={sugForm.secondedByUid} onChange={(e) => setSugForm({ ...sugForm, secondedByUid: e.target.value })}><option value="">None</option>{m.attendance.filter((a) => a.status === 'present' && a.uid !== sugForm.movedByUid).map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</select></Field>
              <Field label="Vote method"><select className={inputCls} value={sugForm.voteMethod} onChange={(e) => setSugForm({ ...sugForm, voteMethod: e.target.value as 'voice' | 'roll_call' })}><option value="voice">Voice</option><option value="roll_call">Roll call</option></select></Field>
            </div>
            <div className="space-y-1">
              {m.attendance.filter((a) => a.status === 'present' && a.isVotingMember && !a.departedAt).map((a) => (
                <div key={a.uid} className="flex flex-wrap items-center gap-3 text-sm bg-slate-950 rounded px-2 py-1">
                  <span className="flex-1 text-slate-200">{a.name}</span>
                  {(['aye', 'nay', 'abstain', 'recuse'] as VoteChoice[]).map((v) => <label key={v} className="flex items-center gap-1 text-xs text-slate-300"><input type="radio" name={`s-${a.uid}`} checked={sugForm.votes[a.uid] === v} onChange={() => setSugForm({ ...sugForm, votes: { ...sugForm.votes, [a.uid]: v } })} />{v}</label>)}
                </div>
              ))}
            </div>
            <Button loading={act.busy} disabled={!sugForm.movedByUid} onClick={() => act.run(async () => {
              const votes = Object.entries(sugForm.votes).filter(([, v]) => v).map(([uid, vote]) => ({ uid, vote, ...(vote === 'recuse' ? { recusalReason: 'Recorded from meeting' } : {}) }));
              await boardFetch('board-motions?action=record', { body: { meetingId, text: sugForm.text, motionType: 'main', movedByUid: sugForm.movedByUid, secondedByUid: sugForm.secondedByUid || undefined, requiresSecond: false, voteMethod: sugForm.voteMethod, votes, sourceSegmentIds: confirmSug.sourceSegmentIds, fromSuggestion: { minutesId: current.id, tempId: confirmSug.tempId } } });
              setConfirmSug(null);
            }, 'Motion recorded in the official voting record.')}>Record motion & votes</Button>
          </div>
        )}
      </Modal>
    </div>
  );
};
