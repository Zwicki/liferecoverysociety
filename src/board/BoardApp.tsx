import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { BoardSessionProvider, useBoardSession } from './hooks/useBoardSession';
import { BoardLogin } from './components/BoardLogin';
import { BoardLayout } from './components/BoardLayout';
import { Alert, Button, Spinner } from './components/ui';
import { AccessGate } from './pages/AccessGate';
import { DashboardPage } from './pages/DashboardPage';
import { RosterPage } from './pages/RosterPage';
import { DocumentsLibraryPage } from './pages/DocumentsLibraryPage';
import { DocumentDetailPage } from './pages/DocumentDetailPage';
import { SettingsPage } from './pages/SettingsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { MeetingsListPage } from './pages/MeetingsListPage';
import { MeetingDetailPage } from './pages/MeetingDetailPage';
import { LiveMeetingConsolePage } from './pages/LiveMeetingConsolePage';
import { TranscriptReviewPage } from './pages/TranscriptReviewPage';
import { MinutesEditorPage } from './pages/MinutesEditorPage';
import { MotionsPage } from './pages/MotionsPage';
import { MotionDetailPage } from './pages/MotionDetailPage';
import { VoteBallotPage } from './pages/VoteBallotPage';
import { WrittenConsentPage } from './pages/WrittenConsentPage';
import { PublishPage } from './pages/PublishPage';

const Shell: React.FC = () => {
  const { authUser, authLoading, session, sessionLoading, sessionError, refresh } = useBoardSession();

  if (authLoading) return <div className="min-h-screen bg-slate-950"><Spinner label="Loading board portal…" /></div>;
  if (!authUser) return <BoardLogin />;
  if (!session && sessionLoading) return <div className="min-h-screen bg-slate-950"><Spinner label="Checking your board membership…" /></div>;
  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-3">
          <Alert kind="error">{sessionError || 'Could not load your board session.'}</Alert>
          <Button onClick={() => void refresh()}>Try again</Button>
        </div>
      </div>
    );
  }
  if (!session.member && !(session.isSuperAdmin && session.orgExists)) return <AccessGate />;

  return (
    <BoardLayout>
      <Routes>
        <Route index element={<DashboardPage />} />
        <Route path="roster" element={<RosterPage />} />
        <Route path="documents" element={<DocumentsLibraryPage />} />
        <Route path="documents/:documentId" element={<DocumentDetailPage />} />
        <Route path="meetings" element={<MeetingsListPage />} />
        <Route path="meetings/:meetingId" element={<MeetingDetailPage />} />
        <Route path="meetings/:meetingId/live" element={<LiveMeetingConsolePage />} />
        <Route path="meetings/:meetingId/transcript" element={<TranscriptReviewPage />} />
        <Route path="meetings/:meetingId/minutes" element={<MinutesEditorPage />} />
        <Route path="motions" element={<MotionsPage />} />
        <Route path="motions/new-consent" element={<WrittenConsentPage />} />
        <Route path="motions/:motionId" element={<MotionDetailPage />} />
        <Route path="vote/:motionId" element={<VoteBallotPage />} />
        <Route path="publish" element={<PublishPage />} />
        <Route path="audit" element={<AuditLogPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="accept" element={<Navigate to="/board" replace />} />
        <Route path="*" element={<Navigate to="/board" replace />} />
      </Routes>
    </BoardLayout>
  );
};

/** Lazy-loaded entry point for /board/* (keeps Firebase out of the public bundle). */
const BoardApp: React.FC = () => (
  <BoardSessionProvider>
    <Shell />
  </BoardSessionProvider>
);

export default BoardApp;
