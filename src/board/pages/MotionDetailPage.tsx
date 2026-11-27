import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import type { BoardMember, BoardMotion, BoardVote } from '../../shared/board/types';
import { Alert, Badge, Button, Card, fmtDate, Spinner, useAction } from '../components/ui';
import { motionBadge } from './MotionsPage';

export const MotionDetailPage: React.FC = () => {
  const { motionId } = useParams();
  const { session, isOfficer } = useBoardSession();
  const motion = useOrgDoc<BoardMotion>('lrs_board_motions', motionId);
  const votes = useOrgCollection<BoardVote>('lrs_board_votes', { filters: [['motionId', motionId]], enabled: Boolean(motionId) });
  const members = useOrgCollection<BoardMember>('lrs_board_members');
  const act = useAction();

  if (motion.loading) return <Spinner />;
  if (!motion.data) return <Alert kind="error">Motion not found.</Alert>;
  const m = motion.data;
  const uid = session?.user.uid;
  const nameOf = (u: string) => members.data.find((x) => x.uid === u)?.displayName || u;
  const showAll = m.status === 'closed' || isOfficer;
  const voted = new Set(votes.data.map((v) => v.uid));

  return (
    <div className="space-y-4">
      <Link to="/board/motions" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> All motions</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500">Motion {m.motionNumber} · {m.motionType.replace(/_/g, ' ')}</div>
          <h1 className="text-xl font-bold text-white mt-1">{m.text}</h1>
        </div>
        {motionBadge(m)}
      </div>
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success">{act.success}</Alert>}

      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Details">
          <dl className="text-sm space-y-1.5">
            <div className="flex justify-between"><dt className="text-slate-400">Moved by</dt><dd className="text-slate-200">{m.movedByName || '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-400">Seconded by</dt><dd className="text-slate-200">{m.secondedByName || (m.requiresSecond ? 'awaiting second' : 'not required')}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-400">Vote method</dt><dd className="text-slate-200">{m.voteMethod.replace(/_/g, ' ')}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-400">Context</dt><dd className="text-slate-200">{m.meetingId ? <Link className="underline" to={`/board/meetings/${m.meetingId}`}>Meeting</Link> : 'Between meetings'}</dd></div>
            {m.quorumAtOpen && <div className="flex justify-between"><dt className="text-slate-400">Quorum when opened</dt><dd className="text-slate-200">{m.quorumAtOpen.presentVoting} present / {m.quorumAtOpen.required} required</dd></div>}
            {m.openedAt && <div className="flex justify-between"><dt className="text-slate-400">Opened</dt><dd className="text-slate-200">{fmtDate(m.openedAt as string, true)}</dd></div>}
            {m.closesAt && <div className="flex justify-between"><dt className="text-slate-400">Deadline</dt><dd className="text-slate-200">{fmtDate(m.closesAt as string, true)}</dd></div>}
            {m.closedAt && <div className="flex justify-between"><dt className="text-slate-400">Closed</dt><dd className="text-slate-200">{fmtDate(m.closedAt as string, true)}</dd></div>}
            {m.origin === 'ai_suggestion_confirmed' && <div><Badge color="purple">Confirmed by secretary from AI suggestion</Badge></div>}
          </dl>
          {m.resultExplanation && <p className="mt-3 text-sm text-slate-200 bg-slate-950 rounded p-2">{m.resultExplanation}</p>}
          {m.tally && <p className="mt-2 text-xs text-slate-400">Aye {m.tally.aye} · Nay {m.tally.nay} · Abstain {m.tally.abstain} · Recused {m.tally.recuse} · No response {m.tally.notVoted}</p>}
        </Card>

        <Card title={`Ballots (${votes.data.length}/${m.eligibleVoterUids.length})`}>
          {m.status === 'open' && uid && m.eligibleVoterUids.includes(uid) && ['electronic_in_meeting', 'written_consent'].includes(m.voteMethod) && (
            <Link to={`/board/vote/${m.id}`}><Button className="mb-3">{voted.has(uid) ? 'Change my vote' : 'Cast my vote'}</Button></Link>
          )}
          <ul className="space-y-1 text-sm">
            {m.eligibleVoterUids.map((u) => {
              const v = votes.data.find((x) => x.uid === u);
              return (
                <li key={u} className="flex items-center justify-between bg-slate-950 rounded px-2 py-1.5">
                  <span className="text-slate-200">{nameOf(u)}</span>
                  {v && (showAll || v.uid === uid) ? <span className={v.vote === 'aye' ? 'text-emerald-400' : v.vote === 'nay' ? 'text-red-400' : 'text-slate-400'}>{v.vote}{v.recusalReason ? ` (${v.recusalReason})` : ''}</span>
                    : v ? <span className="text-slate-500">voted</span> : <span className="text-slate-600">no response</span>}
                </li>
              );
            })}
          </ul>
          {isOfficer && m.status === 'open' && (
            <Button className="mt-3" variant="success" loading={act.busy} onClick={() => act.run(() => boardFetch('board-motions?action=close', { body: { motionId: m.id } }), 'Vote closed.')}>Close vote now</Button>
          )}
          {isOfficer && m.status === 'draft' && !m.meetingId && (
            <Button className="mt-3" loading={act.busy} onClick={() => act.run(() => boardFetch('board-motions?action=open', { body: { motionId: m.id } }), 'Written consent opened; directors have been notified.')}>Open for written consent</Button>
          )}
        </Card>
      </div>
    </div>
  );
};
