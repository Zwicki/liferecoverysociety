import React from 'react';
import { Link } from 'react-router-dom';
import { FileSignature, Gavel, CalendarDays, FileClock, MessageSquarePlus, ClipboardCheck } from 'lucide-react';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection } from '../hooks/useOrgQuery';
import type { BoardDocument, BoardMeeting, BoardMinutes, BoardMotion, BoardSignoff, BoardDocumentSuggestion } from '../../shared/board/types';
import { Badge, Card, EmptyState, fmtDate, PageHeader, Spinner } from '../components/ui';

export const DashboardPage: React.FC = () => {
  const { session, isOfficer } = useBoardSession();
  const uid = session?.user.uid;
  const docs = useOrgCollection<BoardDocument>('lrs_board_documents');
  const mySignoffs = useOrgCollection<BoardSignoff>('lrs_board_signoffs', { filters: [['uid', uid]], enabled: Boolean(uid) });
  const meetings = useOrgCollection<BoardMeeting>('lrs_board_meetings', { order: ['scheduledStart', 'desc'], limit: 10 });
  const openMotions = useOrgCollection<BoardMotion>('lrs_board_motions', { filters: [['status', 'open']] });
  const openSuggestions = useOrgCollection<BoardDocumentSuggestion>('lrs_board_document_suggestions', { filters: [['status', 'open']], enabled: isOfficer });
  const reviewMinutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['status', 'distributed']] });

  const signedVersionIds = new Set(mySignoffs.data.map((s) => s.versionId));
  const needsSignoff = docs.data.filter((d) => d.status !== 'retired' && d.currentVersionId && !signedVersionIds.has(d.currentVersionId));
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const reviewsDue = docs.data.filter((d) => d.status !== 'retired' && d.nextReviewDue && d.nextReviewDue <= soon);
  const upcoming = meetings.data.filter((m) => ['scheduled', 'in_progress'].includes(m.status));
  const myPendingVotes = openMotions.data.filter((m) => uid && m.eligibleVoterUids?.includes(uid));

  return (
    <div>
      <PageHeader
        title={`Welcome${session?.member?.displayName ? `, ${session.member.displayName.split(' ')[0]}` : ''}`}
        subtitle="Your governance tasks at a glance."
      />
      <div className="grid md:grid-cols-2 gap-4">
        <Card title={<span className="flex items-center gap-2"><Gavel className="w-4 h-4 text-amber-400" /> My pending votes</span>}>
          {openMotions.loading ? <Spinner /> : myPendingVotes.length === 0 ? (
            <EmptyState title="No open votes for you." />
          ) : (
            <ul className="space-y-2">
              {myPendingVotes.map((m) => (
                <li key={m.id}>
                  <Link to={`/board/vote/${m.id}`} className="block p-3 rounded-lg bg-slate-950 border border-slate-800 hover:border-amber-500/50">
                    <div className="text-sm text-white line-clamp-2">{m.text}</div>
                    <div className="text-xs text-slate-400 mt-1">
                      {m.motionNumber} · {m.voteMethod === 'written_consent' ? `Written consent — closes ${fmtDate(m.closesAt as string, true)}` : 'In-meeting vote'}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><FileSignature className="w-4 h-4 text-amber-400" /> Documents awaiting my sign-off</span>}>
          {docs.loading || mySignoffs.loading ? <Spinner /> : needsSignoff.length === 0 ? (
            <EmptyState title="You're all signed up to date." />
          ) : (
            <ul className="space-y-2">
              {needsSignoff.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2">
                  <Link to={`/board/documents/${d.id}`} className="text-sm text-slate-200 hover:text-amber-300">{d.title}</Link>
                  <Badge color="amber">v{d.currentVersionNumber}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><CalendarDays className="w-4 h-4 text-amber-400" /> Upcoming meetings</span>}>
          {meetings.loading ? <Spinner /> : upcoming.length === 0 ? (
            <EmptyState title="No meetings scheduled." />
          ) : (
            <ul className="space-y-2">
              {upcoming.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <Link to={`/board/meetings/${m.id}`} className="text-sm text-slate-200 hover:text-amber-300">{m.title}</Link>
                  <span className="text-xs text-slate-400">{fmtDate(m.scheduledStart as string, true)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><ClipboardCheck className="w-4 h-4 text-amber-400" /> Draft minutes to review</span>}>
          {reviewMinutes.loading ? <Spinner /> : reviewMinutes.data.length === 0 ? (
            <EmptyState title="No minutes are out for review." />
          ) : (
            <ul className="space-y-2">
              {reviewMinutes.data.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <Link to={`/board/meetings/${m.meetingId}/minutes`} className="text-sm text-slate-200 hover:text-amber-300">
                    {m.body?.header?.meetingTitle || 'Meeting minutes'} (v{m.versionNumber})
                  </Link>
                  <span className="text-xs text-slate-400">Comments due {fmtDate(m.reviewDeadline as string)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><FileClock className="w-4 h-4 text-amber-400" /> Policy reviews due (next 60 days)</span>}>
          {docs.loading ? <Spinner /> : reviewsDue.length === 0 ? (
            <EmptyState title="No reviews due soon." />
          ) : (
            <ul className="space-y-2">
              {reviewsDue.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2">
                  <Link to={`/board/documents/${d.id}`} className="text-sm text-slate-200 hover:text-amber-300">{d.title}</Link>
                  <Badge color={d.nextReviewDue! < today ? 'red' : 'amber'}>{d.nextReviewDue! < today ? 'Overdue' : `Due ${d.nextReviewDue}`}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {isOfficer && (
          <Card title={<span className="flex items-center gap-2"><MessageSquarePlus className="w-4 h-4 text-amber-400" /> Open suggested edits</span>}>
            {openSuggestions.loading ? <Spinner /> : openSuggestions.data.length === 0 ? (
              <EmptyState title="No open suggestions." />
            ) : (
              <ul className="space-y-2">
                {openSuggestions.data.slice(0, 8).map((s) => (
                  <li key={s.id} className="text-sm">
                    <Link to={`/board/documents/${s.documentId}`} className="text-slate-200 hover:text-amber-300">
                      {s.authorName}: “{s.anchorText.slice(0, 60)}{s.anchorText.length > 60 ? '…' : ''}”
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
};
