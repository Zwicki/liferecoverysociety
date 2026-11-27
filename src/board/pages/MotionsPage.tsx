import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FilePlus2 } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import type { BoardDocument, BoardDocumentVersion, BoardMeeting, BoardMember, BoardMotion } from '../../shared/board/types';
import { Alert, Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader, Spinner, useAction } from '../components/ui';

export const motionBadge = (m: BoardMotion) =>
  m.status === 'closed' ? <Badge color={m.result === 'passed' ? 'green' : 'red'}>{m.result}</Badge>
  : m.status === 'open' ? <Badge color="amber">voting open</Badge>
  : <Badge>{m.status.replace('_', ' ')}</Badge>;

export const MotionsPage: React.FC = () => {
  const { session } = useBoardSession();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const motions = useOrgCollection<BoardMotion>('lrs_board_motions', { order: ['createdAt', 'desc'], limit: 200 });
  const meetings = useOrgCollection<BoardMeeting>('lrs_board_meetings', { filters: [['status', 'in_progress']] });
  const members = useOrgCollection<BoardMember>('lrs_board_members', { filters: [['status', 'active']] });
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const adopt = params.get('newMotion') === 'adopt';
  const doc = useOrgDoc<BoardDocument>('lrs_board_documents', adopt ? params.get('documentId') : null);
  const version = useOrgDoc<BoardDocumentVersion>('lrs_board_document_versions', adopt ? params.get('versionId') : null);
  const [adoptForm, setAdoptForm] = useState({ target: '', movedByUid: '' });
  const act = useAction();

  const shown = useMemo(() => motions.data.filter((m) => (tab === 'open' ? ['open', 'draft', 'pending_second'].includes(m.status) : true)), [motions.data, tab]);
  const uid = session?.user.uid;

  return (
    <div>
      <PageHeader
        title="Motions & Votes"
        subtitle="Every motion, vote, and recusal — permanently recorded."
        actions={session?.org?.governance.allowBetweenMeetingVoting && <Link to="/board/motions/new-consent"><Button><FilePlus2 className="w-4 h-4" /> Between-meeting action</Button></Link>}
      />
      <div className="flex gap-2 mb-3">
        <Button size="sm" variant={tab === 'open' ? 'primary' : 'secondary'} onClick={() => setTab('open')}>Open & pending</Button>
        <Button size="sm" variant={tab === 'all' ? 'primary' : 'secondary'} onClick={() => setTab('all')}>All motions</Button>
      </div>
      <Card>
        {motions.loading ? <Spinner /> : motions.error ? <Alert kind="error">{motions.error}</Alert> : shown.length === 0 ? <EmptyState title="No motions here." /> : (
          <ul className="divide-y divide-slate-800">
            {shown.map((m) => (
              <li key={m.id} className="py-3 flex items-start justify-between gap-3">
                <Link to={`/board/motions/${m.id}`} className="flex-1">
                  <div className="text-sm text-white"><span className="text-slate-500">{m.motionNumber}</span> {m.text}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{m.meetingId ? 'In meeting' : 'Between meetings (written consent)'} · {m.voteMethod.replace(/_/g, ' ')} · {fmtDate(m.createdAt as string)}{m.closesAt && m.status === 'open' ? ` · closes ${fmtDate(m.closesAt as string, true)}` : ''}</div>
                </Link>
                <div className="flex items-center gap-2">
                  {m.status === 'open' && uid && m.eligibleVoterUids.includes(uid) && ['electronic_in_meeting', 'written_consent'].includes(m.voteMethod) && <Link to={`/board/vote/${m.id}`}><Button size="sm">Vote</Button></Link>}
                  {motionBadge(m)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={adopt} title="Create adoption motion" onClose={() => setParams({})}>
        {doc.data && version.data ? (
          <div className="space-y-3">
            {act.error && <Alert kind="error">{act.error}</Alert>}
            <p className="text-sm text-slate-300">Adopt <strong>{doc.data.title}</strong> version {version.data.versionNumber}.</p>
            <Field label="How will the board vote?">
              <select className={inputCls} value={adoptForm.target} onChange={(e) => setAdoptForm({ ...adoptForm, target: e.target.value })}>
                <option value="">Select…</option>
                {meetings.data.map((mt) => <option key={mt.id} value={mt.id}>In the current meeting: {mt.title}</option>)}
                {session?.org?.governance.allowBetweenMeetingVoting && <option value="__consent">Between meetings (written consent)</option>}
              </select>
            </Field>
            {adoptForm.target && adoptForm.target !== '__consent' && (
              <Field label="Moved by">
                <select className={inputCls} value={adoptForm.movedByUid} onChange={(e) => setAdoptForm({ ...adoptForm, movedByUid: e.target.value })}>
                  <option value="">Select…</option>
                  {members.data.map((x) => <option key={x.uid} value={x.uid}>{x.displayName}</option>)}
                </select>
              </Field>
            )}
            <Button loading={act.busy} disabled={!adoptForm.target || (adoptForm.target !== '__consent' && !adoptForm.movedByUid)} onClick={() => act.run(async () => {
              const r = await boardFetch<{ motionId: string }>('board-motions?action=create', {
                body: {
                  meetingId: adoptForm.target === '__consent' ? null : adoptForm.target,
                  motionType: doc.data!.docType === 'bylaws' ? 'adopt_bylaw_amendment' : 'adopt_policy',
                  text: `Motion to adopt "${doc.data!.title}" version ${version.data!.versionNumber} as presented.`,
                  linkedDocumentVersionId: version.data!.id,
                  voteMethod: adoptForm.target === '__consent' ? 'written_consent' : 'roll_call',
                  ...(adoptForm.target !== '__consent' ? { movedByUid: adoptForm.movedByUid } : {}),
                },
              });
              setParams({});
              nav(adoptForm.target === '__consent' ? `/board/motions/${r.motionId}` : `/board/meetings/${adoptForm.target}/live`);
            })}>Create motion</Button>
          </div>
        ) : <Spinner />}
      </Modal>
    </div>
  );
};
