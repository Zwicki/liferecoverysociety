import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ThumbsUp, ThumbsDown, MinusCircle, ShieldOff, CheckCircle2 } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import type { BoardMotion, BoardVote } from '../../shared/board/types';
import type { VoteChoice } from '../../shared/board/constants';
import { Alert, Button, Card, Field, fmtDate, inputCls, Spinner, useAction } from '../components/ui';

const CHOICES: Array<{ v: VoteChoice; label: string; icon: React.ElementType; cls: string }> = [
  { v: 'aye', label: 'Aye', icon: ThumbsUp, cls: 'border-emerald-600 bg-emerald-950/40 text-emerald-200' },
  { v: 'nay', label: 'Nay', icon: ThumbsDown, cls: 'border-red-600 bg-red-950/40 text-red-200' },
  { v: 'abstain', label: 'Abstain', icon: MinusCircle, cls: 'border-slate-500 bg-slate-800 text-slate-200' },
  { v: 'recuse', label: 'Recuse (conflict of interest)', icon: ShieldOff, cls: 'border-violet-600 bg-violet-950/40 text-violet-200' },
];

export const VoteBallotPage: React.FC = () => {
  const { motionId } = useParams();
  const { session } = useBoardSession();
  const uid = session?.user.uid;
  const motion = useOrgDoc<BoardMotion>('lrs_board_motions', motionId);
  const myVote = useOrgCollection<BoardVote>('lrs_board_votes', { filters: [['motionId', motionId], ['uid', uid]], enabled: Boolean(motionId && uid) });
  const [choice, setChoice] = useState<VoteChoice | null>(null);
  const [reason, setReason] = useState('');
  const [attest, setAttest] = useState(false);
  const act = useAction();

  if (motion.loading) return <Spinner />;
  if (!motion.data) return <Alert kind="error">Motion not found.</Alert>;
  const m = motion.data;
  const existing = myVote.data[0];
  const eligible = uid ? m.eligibleVoterUids.includes(uid) : false;
  const consent = m.voteMethod === 'written_consent';

  return (
    <div className="max-w-2xl space-y-4">
      <Link to={`/board/motions/${m.id}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> Motion details</Link>
      <Card title={`${consent ? 'Written consent' : 'Ballot'} — motion ${m.motionNumber}`}>
        <p className="text-lg text-white leading-relaxed">{m.text}</p>
        <p className="text-xs text-slate-400 mt-2">Moved by {m.movedByName || '—'}{m.secondedByName ? `, seconded by ${m.secondedByName}` : ''}.{m.closesAt ? ` Responses due ${fmtDate(m.closesAt as string, true)}.` : ''}</p>
        {consent && session?.org?.governance.betweenMeetingRequiresUnanimousWrittenConsent && (
          <Alert kind="info">This action passes only if <strong>every</strong> voting director consents in writing. Any “no”, abstention, recusal, or missing response means it does not pass.</Alert>
        )}
      </Card>

      {act.success && <Alert kind="success">{act.success}</Alert>}
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {m.status !== 'open' ? <Alert kind="info">Voting on this motion is closed.{m.resultExplanation ? ` ${m.resultExplanation}` : ''}</Alert>
        : !eligible ? <Alert kind="warning">You are not an eligible voter on this motion. (For in-meeting votes, you must be marked present before voting opens.)</Alert>
        : !['electronic_in_meeting', 'written_consent'].includes(m.voteMethod) ? <Alert kind="info">This is a voice or roll-call vote. The secretary is recording votes in the meeting.</Alert>
        : (
          <Card>
            {existing && <p className="text-sm text-emerald-300 mb-3 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> Your current vote: <strong>{existing.vote}</strong>. You may change it until voting closes.</p>}
            <div className="grid sm:grid-cols-2 gap-3">
              {CHOICES.map((c) => (
                <button key={c.v} onClick={() => setChoice(c.v)} className={`flex items-center gap-3 p-4 rounded-xl border-2 text-left transition ${choice === c.v ? c.cls : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'}`}>
                  <c.icon className="w-6 h-6" /> <span className="font-bold">{consent && c.v === 'aye' ? 'I consent' : consent && c.v === 'nay' ? 'I do not consent' : c.label}</span>
                </button>
              ))}
            </div>
            {choice === 'recuse' && (
              <Field label="Briefly describe your conflict of interest (recorded as a disclosure)">
                <textarea className={`${inputCls} h-20 mt-3`} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            )}
            {consent && choice && (
              <label className="flex items-start gap-2 text-sm text-slate-300 mt-4">
                <input type="checkbox" className="mt-1" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
                I understand this is my signed, written response as a director to the action above, recorded with today's date.
              </label>
            )}
            <Button className="mt-4" size="lg" disabled={!choice || (choice === 'recuse' && !reason.trim()) || (consent && !attest)} loading={act.busy}
              onClick={() => act.run(() => boardFetch('board-vote?action=cast', { body: { motionId: m.id, vote: choice, recusalReason: reason || undefined, conflictDescription: reason || undefined, attest } }), 'Your vote has been recorded.')}>
              Submit {existing ? 'changed ' : ''}vote
            </Button>
          </Card>
        )}
    </div>
  );
};
