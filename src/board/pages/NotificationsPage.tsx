import React from 'react';
import { Link } from 'react-router-dom';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { boardDb } from '../firebaseClient';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection } from '../hooks/useOrgQuery';
import type { BoardNotification } from '../../shared/board/types';
import { Alert, Button, Card, EmptyState, fmtDate, PageHeader, Spinner } from '../components/ui';

export const NotificationsPage: React.FC = () => {
  const { session, refresh } = useBoardSession();
  const uid = session?.user.uid;
  const notes = useOrgCollection<BoardNotification>('lrs_board_notifications', {
    filters: [['recipientUid', uid]],
    order: ['createdAt', 'desc'],
    limit: 100,
    enabled: Boolean(uid),
  });

  // The only client-side write allowed by security rules: marking your own notification read.
  const markRead = async (id: string) => {
    try {
      await updateDoc(doc(boardDb, 'lrs_board_notifications', id), { readAt: serverTimestamp() });
      void refresh();
    } catch {
      /* ignore */
    }
  };
  const unread = notes.data.filter((n) => !n.readAt);

  return (
    <div>
      <PageHeader
        title="Notifications"
        actions={unread.length > 0 && <Button variant="secondary" onClick={() => Promise.all(unread.map((n) => markRead(n.id)))}>Mark all read</Button>}
      />
      <Card>
        {notes.loading ? <Spinner /> : notes.error ? <Alert kind="error">{notes.error}</Alert> : notes.data.length === 0 ? <EmptyState title="No notifications yet." /> : (
          <ul className="divide-y divide-slate-800">
            {notes.data.map((n) => (
              <li key={n.id} className={`py-3 flex items-start justify-between gap-3 ${n.readAt ? 'opacity-60' : ''}`}>
                <Link to={n.link} onClick={() => !n.readAt && markRead(n.id)} className="flex-1">
                  <div className="text-sm text-white font-medium">{!n.readAt && <span className="inline-block w-2 h-2 rounded-full bg-amber-400 mr-2" />}{n.title}</div>
                  <div className="text-xs text-slate-400">{n.body}</div>
                  <div className="text-[11px] text-slate-600 mt-0.5">{fmtDate(n.createdAt as string, true)}</div>
                </Link>
                {!n.readAt && <button className="text-xs text-slate-400 hover:text-white" onClick={() => markRead(n.id)}>Mark read</button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};
