import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Mic, Square, Lock, Unlock, Gavel, UserCheck, LogOut as Depart, Upload, AlertTriangle } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import { evaluateQuorum, presentVotingMembers } from '../../shared/board/quorum';
import { MOTION_TYPES, type MotionType, type VoteChoice } from '../../shared/board/constants';
import type { BoardAgendaItem, BoardMeeting, BoardMinutes, BoardMotion, BoardRecording, BoardVote } from '../../shared/board/types';
import { Alert, Badge, Button, Card, Field, inputCls, Modal, Spinner, useAction } from '../components/ui';
import { findUnsentRuns, MeetingRecorder, uploadRun } from '../recorder/MeetingRecorder';

const fmtElapsed = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export const LiveMeetingConsolePage: React.FC = () => {
  const { meetingId } = useParams();
  const { session, isOfficer } = useBoardSession();
  const meeting = useOrgDoc<BoardMeeting>('lrs_board_meetings', meetingId);
  const recording = useOrgDoc<BoardRecording>('lrs_board_recordings', meetingId);
  const agenda = useOrgCollection<BoardAgendaItem>('lrs_board_agenda_items', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId) });
  const motions = useOrgCollection<BoardMotion>('lrs_board_motions', { filters: [['meetingId', meetingId]], enabled: Boolean(meetingId) });
  const pendingMinutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['status', 'pending_approval']] });
  const distributedMinutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['status', 'distributed']] });
  const recorderRef = useRef<MeetingRecorder | null>(null);
  const [recState, setRecState] = useState<'idle' | 'recording' | 'uploading'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [unsent, setUnsent] = useState<number[]>([]);
  const [presiding, setPresiding] = useState('');
  const [consent, setConsent] = useState(false);
  const [motionOpen, setMotionOpen] = useState(false);
  const [motionForm, setMotionForm] = useState({ text: '', motionType: 'main' as MotionType, movedByUid: '', secondedByUid: '', voteMethod: 'roll_call' as 'voice' | 'roll_call' | 'electronic_in_meeting', linkedMinutesId: '', agendaItemId: '' });
  const [rollFor, setRollFor] = useState<BoardMotion | null>(null);
  const [rollVotes, setRollVotes] = useState<Record<string, VoteChoice | ''>>({});
  const [rollReasons, setRollReasons] = useState<Record<string, string>>({});
  const act = useAction();

  useEffect(() => {
    if (meetingId) findUnsentRuns(meetingId).then(setUnsent).catch(() => undefined);
  }, [meetingId, recState]);

  useEffect(() => {
    if (recState !== 'recording') return;
    const t = setInterval(() => {
      const r = recorderRef.current;
      if (r) {
        setElapsed(Math.round((Date.now() - r.startedAt) / 1000));
        setLevel(r.level());
      }
    }, 250);
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      clearInterval(t);
      window.removeEventListener('beforeunload', warn);
    };
  }, [recState]);

  const items = useMemo(() => [...agenda.data].sort((a, b) => a.order - b.order), [agenda.data]);
  if (!isOfficer) return <Alert kind="error">Only officers can run the live meeting console.</Alert>;
  if (meeting.loading) return <Spinner />;
  if (!meeting.data) return <Alert kind="error">Meeting not found.</Alert>;
  const m = meeting.data;
  const att = m.attendance || [];
  const present = presentVotingMembers(att);
  const quorum = evaluateQuorum({ rule: session?.org?.governance.quorumRule || { type: 'majority_of_seated' }, seatedVoting: m.seatedVotingCount, presentVotingCount: present.length });
  const inClosed = Boolean(recording.data?.closedSessionGaps?.some((g) => !g.endedAt));
  const presentMembers = att.filter((a) => a.status === 'present' && !a.departedAt);
  const approvableMinutes = [...pendingMinutes.data, ...distributedMinutes.data].filter((x) => x.meetingId !== meetingId);

  const attendance = (entries: Array<Record<string, unknown>>) => act.run(() => boardFetch('board-meetings?action=attendance', { body: { meetingId, entries } }));

  const startRecording = () =>
    act.run(async () => {
      const { runIndex } = await boardFetch<{ runIndex: number }>('board-recording?action=start-run', { body: { meetingId, source: 'live' } });
      const r = new MeetingRecorder();
      try {
        await r.start(meetingId!, runIndex);
      } catch (err) {
        await boardFetch('board-recording?action=mark-stopped', { body: { meetingId, runIndex } }).catch(() => undefined);
        throw new Error(`Microphone unavailable: ${(err as Error).message}. Allow microphone access for this site and try again.`);
      }
      recorderRef.current = r;
      setElapsed(0);
      setRecState('recording');
    });

  const stopAndUpload = async () => {
    const r = recorderRef.current;
    if (!r) return;
    setRecState('uploading');
    await r.stop();
    await boardFetch('board-recording?action=mark-stopped', { body: { meetingId, runIndex: r.runIndex } }).catch(() => undefined);
    try {
      await uploadRun(meetingId!, r.runIndex, setUploadPct);
    } finally {
      recorderRef.current = null;
      setUploadPct(null);
      setRecState('idle');
    }
  };

  const toggleClosed = () =>
    act.run(async () => {
      if (!inClosed && recorderRef.current) await stopAndUpload();
      await boardFetch('board-recording?action=closed-session', { body: { meetingId, on: !inClosed } });
    }, inClosed ? 'Back in open session. You may resume recording.' : 'Closed session: recording is OFF.');

  const roleBadge = (mo: BoardMotion) => <Badge color={mo.status === 'open' ? 'red' : mo.status === 'closed' ? (mo.result === 'passed' ? 'green' : 'slate') : 'amber'}>{mo.status === 'closed' ? mo.result : mo.status.replace('_', ' ')}</Badge>;

  return (
    <div className="space-y-4">
      <Link to={`/board/meetings/${meetingId}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> Meeting details</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-white">Live: {m.title}</h1>
        <div className={`px-3 py-1.5 rounded-lg text-sm font-bold ${quorum.met ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
          Quorum {quorum.met ? 'MET' : 'NOT MET'} · {quorum.presentVoting}/{m.seatedVotingCount} voting present ({quorum.required} needed)
        </div>
      </div>
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}
      {unsent.length > 0 && recState === 'idle' && (
        <Alert kind="warning">
          {unsent.length} recording segment(s) on this device were not uploaded.{' '}
          {unsent.map((i) => <button key={i} className="underline mr-2" onClick={() => act.run(() => uploadRun(meetingId!, i, setUploadPct), 'Recovered recording uploaded.')}>Upload segment {i}</button>)}
        </Alert>
      )}

      <Card title={<span className="flex items-center gap-2"><UserCheck className="w-4 h-4 text-amber-400" /> Attendance check-in</span>}>
        <div className="grid sm:grid-cols-2 gap-2">
          {att.map((a) => {
            const here = a.status === 'present' && !a.departedAt;
            return (
              <div key={a.uid} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 border ${here ? 'border-emerald-700/60 bg-emerald-950/30' : 'border-slate-800 bg-slate-950'}`}>
                <div className="text-sm">
                  <span className="text-white">{a.name}</span>{!a.isVotingMember && <span className="text-xs text-slate-500"> non-voting</span>}
                  <div className="text-[11px] text-slate-500">{a.departedAt ? 'departed' : a.status}{a.attendedVia && a.attendedVia !== 'in_person' ? ` · ${a.attendedVia}` : ''}</div>
                </div>
                <div className="flex gap-1">
                  {!here && <>
                    <Button size="sm" variant="success" onClick={() => attendance([{ uid: a.uid, markArrived: true, attendedVia: 'in_person' }])}>Present</Button>
                    {session?.org?.governance.allowRemoteAttendance && <Button size="sm" variant="secondary" onClick={() => attendance([{ uid: a.uid, markArrived: true, attendedVia: 'video' }])}>Remote</Button>}
                    {a.status !== 'excused' && m.status === 'scheduled' && <Button size="sm" variant="ghost" onClick={() => attendance([{ uid: a.uid, status: 'excused' }])}>Excused</Button>}
                  </>}
                  {here && m.status === 'in_progress' && <Button size="sm" variant="ghost" onClick={() => attendance([{ uid: a.uid, markDeparted: true }])}><Depart className="w-3 h-3" /> Left</Button>}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {m.status === 'scheduled' && (
        <Card title="Call to order">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Presiding officer">
              <select className={inputCls} value={presiding} onChange={(e) => setPresiding(e.target.value)}>
                <option value="">Select…</option>
                {presentMembers.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}
              </select>
            </Field>
          </div>
          {m.recordingEnabled && (
            <label className="flex items-start gap-2 text-sm text-slate-300 mt-3">
              <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              Everyone present (directors, staff, and guests) has been told this meeting is being recorded to prepare minutes, and that closed sessions are not recorded.
            </label>
          )}
          <Button className="mt-3" disabled={!presiding} loading={act.busy} onClick={() => act.run(() => boardFetch('board-meetings?action=call-to-order', { body: { meetingId, presidingUid: presiding, recordingConsentConfirmed: consent } }), 'Meeting called to order.')}>
            <Gavel className="w-4 h-4" /> Call meeting to order
          </Button>
          {!quorum.met && <p className="text-xs text-red-300 mt-2 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> No quorum yet. The board may meet, but cannot take binding action without a quorum.</p>}
        </Card>
      )}

      {m.status === 'in_progress' && (
        <>
          <Card title="Recording">
            {inClosed ? (
              <div className="rounded-xl bg-red-950/60 border-2 border-red-600 p-6 text-center">
                <Lock className="w-8 h-8 mx-auto text-red-300" />
                <div className="text-xl font-extrabold text-red-200 mt-2">NOT RECORDING — Executive Session</div>
                <p className="text-sm text-red-300/80 mt-1">Nothing said now is recorded, transcribed, or seen by AI.</p>
                <Button className="mt-4" variant="secondary" loading={act.busy} onClick={toggleClosed}><Unlock className="w-4 h-4" /> End closed session</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-4">
                {!m.recordingEnabled ? <p className="text-sm text-slate-400">Recording is turned off for this meeting.</p> : !m.recordingConsentConfirmed ? (
                  <p className="text-sm text-amber-300">Recording consent was not confirmed at call to order, so recording is disabled.</p>
                ) : recState === 'recording' ? (
                  <>
                    <Button variant="danger" size="lg" loading={act.busy} onClick={() => act.run(stopAndUpload, 'Recording segment saved and uploaded.')}><Square className="w-5 h-5" /> Stop & upload</Button>
                    <div className="flex items-center gap-2 text-red-300 font-mono text-lg"><span className="w-3 h-3 rounded-full bg-red-500 animate-pulse" /> {fmtElapsed(elapsed)}</div>
                    <div className="w-40 h-2 bg-slate-800 rounded overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${level}%` }} /></div>
                  </>
                ) : recState === 'uploading' ? (
                  <div className="flex items-center gap-2 text-sm text-slate-300"><Upload className="w-4 h-4 animate-bounce" /> Uploading… {uploadPct ?? 0}%</div>
                ) : (
                  <Button size="lg" loading={act.busy} onClick={startRecording}><Mic className="w-5 h-5" /> Start recording</Button>
                )}
                <Button variant="danger" className="ml-auto" loading={act.busy} disabled={recState === 'uploading'} onClick={toggleClosed}><Lock className="w-4 h-4" /> Enter closed session</Button>
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-3">Audio is saved on this device every 10 seconds and uploaded when you stop. Keep this tab open while recording.</p>
          </Card>

          <Card title="Agenda">
            <ol className="space-y-1">
              {items.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 text-sm bg-slate-950 rounded px-3 py-2">
                  <span className={a.status === 'done' ? 'text-slate-500 line-through' : 'text-slate-200'}>{a.title}{a.isClosedSession && <Lock className="inline w-3 h-3 ml-1 text-red-400" />}</span>
                  <div className="flex gap-1">
                    {a.status !== 'done' && <Button size="sm" variant="ghost" onClick={() => act.run(() => boardFetch('board-agenda?action=update', { body: { meetingId, agendaItemId: a.id, status: 'done' } }))}>Done</Button>}
                    {(a.expectedMotionText || a.itemType === 'approval_of_minutes') && (
                      <Button size="sm" variant="secondary" onClick={() => { setMotionForm({ ...motionForm, text: a.itemType === 'approval_of_minutes' ? 'Motion to approve the minutes of the prior meeting as distributed.' : a.expectedMotionText || '', motionType: a.itemType === 'approval_of_minutes' ? 'approve_minutes' : 'main', linkedMinutesId: a.linkedMinutesId || '', agendaItemId: a.id }); setMotionOpen(true); }}>Motion</Button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <Card title={<span className="flex items-center gap-2"><Gavel className="w-4 h-4 text-amber-400" /> Motions</span>} actions={<Button size="sm" onClick={() => { setMotionForm({ text: '', motionType: 'main', movedByUid: '', secondedByUid: '', voteMethod: 'roll_call', linkedMinutesId: '', agendaItemId: '' }); setMotionOpen(true); }}>New motion</Button>}>
            {motions.data.length === 0 ? <p className="text-sm text-slate-500">No motions yet.</p> : (
              <ul className="space-y-2">
                {motions.data.sort((a, b) => a.motionNumber.localeCompare(b.motionNumber)).map((mo) => (
                  <li key={mo.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div><span className="text-slate-500">{mo.motionNumber}</span> <span className="text-white">{mo.text}</span></div>
                      {roleBadge(mo)}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">Moved: {mo.movedByName || '—'} · Second: {mo.secondedByName || '—'} · {mo.voteMethod.replace(/_/g, ' ')}</div>
                    {mo.resultExplanation && <div className="text-xs text-slate-300 mt-1">{mo.resultExplanation}</div>}
                    <div className="flex flex-wrap gap-1 mt-2">
                      {mo.status === 'pending_second' && (
                        <select className={`${inputCls} w-auto py-1 text-xs`} defaultValue="" onChange={(e) => e.target.value && act.run(() => boardFetch('board-motions?action=second', { body: { motionId: mo.id, secondedByUid: e.target.value } }))}>
                          <option value="">Seconded by…</option>
                          {presentMembers.filter((p) => p.uid !== mo.movedByUid).map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}
                        </select>
                      )}
                      {mo.status === 'draft' && <Button size="sm" loading={act.busy} onClick={() => act.run(() => boardFetch('board-motions?action=open', { body: { motionId: mo.id } }), 'Voting is open.')}>Open vote</Button>}
                      {mo.status === 'open' && mo.voteMethod !== 'electronic_in_meeting' && <Button size="sm" variant="secondary" onClick={() => { setRollFor(mo); setRollVotes({}); setRollReasons({}); }}>Record votes</Button>}
                      {mo.status === 'open' && <Button size="sm" variant="success" loading={act.busy} onClick={() => act.run(() => boardFetch('board-motions?action=close', { body: { motionId: mo.id } }), 'Vote closed.')}>Close vote</Button>}
                      {mo.status === 'open' && mo.voteMethod === 'electronic_in_meeting' && <Link to={`/board/motions/${mo.id}`}><Button size="sm" variant="ghost">Ballot status</Button></Link>}
                      {['draft', 'pending_second'].includes(mo.status) && <Button size="sm" variant="ghost" onClick={() => act.run(() => boardFetch('board-motions?action=withdraw', { body: { motionId: mo.id } }))}>Withdraw</Button>}
                      {['draft', 'pending_second', 'open'].includes(mo.status) && <Button size="sm" variant="ghost" onClick={() => act.run(() => boardFetch('board-motions?action=table', { body: { motionId: mo.id } }))}>Table</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Button variant="secondary" loading={act.busy} disabled={recState !== 'idle' || inClosed} onClick={() => { if (confirm('Adjourn the meeting?')) void act.run(() => boardFetch('board-meetings?action=adjourn', { body: { meetingId } }), 'Meeting adjourned. Next: transcribe the recording and draft minutes.'); }}>
            Adjourn meeting
          </Button>
        </>
      )}

      {['adjourned', 'minutes_draft', 'minutes_in_review'].includes(m.status) && (
        <Alert kind="info">This meeting is adjourned. <Link className="underline" to={`/board/meetings/${meetingId}/transcript`}>Continue to transcript & minutes →</Link></Alert>
      )}

      <Modal open={motionOpen} title="New motion" onClose={() => setMotionOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            await boardFetch('board-motions?action=create', { body: { meetingId, text: motionForm.text, motionType: motionForm.motionType, movedByUid: motionForm.movedByUid, secondedByUid: motionForm.secondedByUid || undefined, voteMethod: motionForm.voteMethod, linkedMinutesId: motionForm.linkedMinutesId || undefined, agendaItemId: motionForm.agendaItemId || undefined } });
            setMotionOpen(false);
          }, 'Motion recorded.');
        }}>
          <Field label="Motion text"><textarea className={`${inputCls} h-24`} required value={motionForm.text} onChange={(e) => setMotionForm({ ...motionForm, text: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select className={inputCls} value={motionForm.motionType} onChange={(e) => setMotionForm({ ...motionForm, motionType: e.target.value as MotionType })}>
                {MOTION_TYPES.filter((t) => !['unanimous_written_consent', 'adopt_policy', 'adopt_bylaw_amendment'].includes(t)).map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
              </select>
            </Field>
            <Field label="Vote method">
              <select className={inputCls} value={motionForm.voteMethod} onChange={(e) => setMotionForm({ ...motionForm, voteMethod: e.target.value as typeof motionForm.voteMethod })}>
                <option value="roll_call">Roll call (secretary records)</option>
                <option value="voice">Voice vote (secretary records)</option>
                {session?.org?.governance.allowElectronicInMeetingVoting && <option value="electronic_in_meeting">Electronic ballots (members vote on devices)</option>}
              </select>
            </Field>
          </div>
          {motionForm.motionType === 'approve_minutes' && (
            <Field label="Minutes to approve">
              <select className={inputCls} required value={motionForm.linkedMinutesId} onChange={(e) => setMotionForm({ ...motionForm, linkedMinutesId: e.target.value })}>
                <option value="">Select…</option>
                {approvableMinutes.map((x) => <option key={x.id} value={x.id}>{x.body.header.meetingTitle} ({x.body.header.date}) v{x.versionNumber}</option>)}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Moved by">
              <select className={inputCls} required value={motionForm.movedByUid} onChange={(e) => setMotionForm({ ...motionForm, movedByUid: e.target.value })}>
                <option value="">Select…</option>
                {presentMembers.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Seconded by (if already seconded)">
              <select className={inputCls} value={motionForm.secondedByUid} onChange={(e) => setMotionForm({ ...motionForm, secondedByUid: e.target.value })}>
                <option value="">Not yet</option>
                {presentMembers.filter((p) => p.uid !== motionForm.movedByUid).map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}
              </select>
            </Field>
          </div>
          <p className="text-[11px] text-slate-500">To adopt a policy, mark its version "proposed" on the document page, then use "Create adoption motion" there.</p>
          <Button type="submit" loading={act.busy}>Record motion</Button>
        </form>
      </Modal>

      <Modal open={Boolean(rollFor)} title={`Record votes — ${rollFor?.motionNumber || ''}`} onClose={() => setRollFor(null)}>
        {rollFor && (
          <div className="space-y-3">
            <p className="text-sm text-slate-300">{rollFor.text}</p>
            <Button variant="success" loading={act.busy} onClick={() => act.run(async () => { await boardFetch('board-vote?action=record', { body: { motionId: rollFor.id, unanimousAye: true } }); setRollFor(null); }, 'Unanimous aye recorded. Close the vote to finalize.')}>All present voted Aye (unanimous)</Button>
            <div className="space-y-1">
              {rollFor.eligibleVoterUids.map((uid) => {
                const a = att.find((x) => x.uid === uid);
                return (
                  <div key={uid} className="flex flex-wrap items-center gap-2 text-sm bg-slate-950 rounded px-2 py-1.5">
                    <span className="flex-1 text-slate-200">{a?.name || uid}</span>
                    {(['aye', 'nay', 'abstain', 'recuse'] as VoteChoice[]).map((v) => (
                      <label key={v} className="flex items-center gap-1 text-xs text-slate-300"><input type="radio" name={`v-${uid}`} checked={rollVotes[uid] === v} onChange={() => setRollVotes({ ...rollVotes, [uid]: v })} />{v}</label>
                    ))}
                    {rollVotes[uid] === 'recuse' && <input className={`${inputCls} py-1 text-xs`} placeholder="Reason for recusal" value={rollReasons[uid] || ''} onChange={(e) => setRollReasons({ ...rollReasons, [uid]: e.target.value })} />}
                  </div>
                );
              })}
            </div>
            <Button loading={act.busy} onClick={() => act.run(async () => {
              const entries = Object.entries(rollVotes).filter(([, v]) => v).map(([uid, vote]) => ({ uid, vote, ...(vote === 'recuse' ? { recusalReason: rollReasons[uid] || '' } : {}) }));
              await boardFetch('board-vote?action=record', { body: { motionId: rollFor.id, entries } });
              setRollFor(null);
            }, 'Votes recorded. Close the vote to finalize.')}>Save votes</Button>
          </div>
        )}
      </Modal>
    </div>
  );
};

export type { BoardVote };
