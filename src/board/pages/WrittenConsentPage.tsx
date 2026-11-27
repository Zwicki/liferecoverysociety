import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { Alert, Button, Card, Field, inputCls, PageHeader, useAction } from '../components/ui';

export const WrittenConsentPage: React.FC = () => {
  const { session, isOfficer } = useBoardSession();
  const nav = useNavigate();
  const gov = session?.org?.governance;
  const [text, setText] = useState('');
  const [openNow, setOpenNow] = useState(true);
  const act = useAction();

  if (!gov?.allowBetweenMeetingVoting) return <Alert kind="info">Between-meeting actions are turned off in board settings.</Alert>;

  return (
    <div className="max-w-2xl space-y-4">
      <Link to="/board/motions" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> Motions</Link>
      <PageHeader title="Between-meeting action" subtitle={gov.betweenMeetingRequiresUnanimousWrittenConsent ? 'Action by unanimous written consent of all voting directors.' : 'Electronic vote of all voting directors between meetings.'} />
      <Alert kind="warning">Ohio law and our bylaws govern when the board may act without a meeting. This feature is flagged for legal review; until counsel approves, use it only for routine matters.</Alert>
      {act.error && <Alert kind="error">{act.error}</Alert>}
      <Card>
        <Field label="Proposed action (write it exactly as the board should approve it)">
          <textarea className={`${inputCls} h-36`} value={text} onChange={(e) => setText(e.target.value)} placeholder="RESOLVED, that the Board authorizes…" />
        </Field>
        <p className="text-xs text-slate-400 mt-2">All {''}voting directors will be asked to respond within {gov.writtenConsentWindowDays} days. {gov.betweenMeetingRequiresUnanimousWrittenConsent ? 'It passes only if every director consents.' : ''} The result will be listed in the next meeting's minutes.</p>
        {isOfficer && <label className="flex items-center gap-2 text-sm text-slate-300 mt-3"><input type="checkbox" checked={openNow} onChange={(e) => setOpenNow(e.target.checked)} /> Send to directors now</label>}
        {!isOfficer && <p className="text-xs text-slate-500 mt-3">An officer will review and send your proposal to the board.</p>}
        <Button className="mt-4" disabled={!text.trim()} loading={act.busy} onClick={() => act.run(async () => {
          const r = await boardFetch<{ motionId: string }>('board-motions?action=create', { body: { meetingId: null, text, motionType: 'unanimous_written_consent', voteMethod: 'written_consent' } });
          if (isOfficer && openNow) await boardFetch('board-motions?action=open', { body: { motionId: r.motionId } });
          nav(`/board/motions/${r.motionId}`);
        })}>{isOfficer && openNow ? 'Create and send' : 'Submit proposal'}</Button>
      </Card>
    </div>
  );
};
