import React, { useEffect, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { signOut, sendEmailVerification } from 'firebase/auth';
import {
  LayoutDashboard,
  Users,
  FileText,
  CalendarDays,
  Gavel,
  ScrollText,
  Settings,
  Bell,
  LogOut,
  Menu,
  X,
  Scale,
  Globe,
} from 'lucide-react';
import { boardAuth } from '../firebaseClient';
import { useBoardSession } from '../hooks/useBoardSession';
import { ROLE_LABELS } from '../../shared/board/constants';
import { Alert } from './ui';

const NAV = [
  { to: '/board', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/board/meetings', label: 'Meetings', icon: CalendarDays },
  { to: '/board/motions', label: 'Motions & Votes', icon: Gavel },
  { to: '/board/documents', label: 'Bylaws & Policies', icon: FileText },
  { to: '/board/roster', label: 'Board Roster', icon: Users },
  { to: '/board/publish', label: 'Transparency', icon: Globe, officer: true },
  { to: '/board/audit', label: 'Audit Trail', icon: ScrollText, officer: true },
  { to: '/board/settings', label: 'Settings', icon: Settings },
];

export const BoardLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session, role, isOfficer, authUser } = useBoardSession();
  const [open, setOpen] = useState(false);
  const [verifySent, setVerifySent] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Board Portal | Life Recovery Society';
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    const prevRobots = meta?.content;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    meta.content = 'noindex, nofollow';
    return () => {
      document.title = prevTitle;
      if (meta && prevRobots) meta.content = prevRobots;
    };
  }, []);

  const governance = session?.org?.governance;
  const nav = NAV.filter((n) => !n.officer || isOfficer);

  const sidebar = (
    <nav className="flex flex-col h-full">
      <Link to="/board" className="flex items-center gap-3 px-5 py-5 border-b border-slate-800">
        <img src="/assets/lrs-logo.png" alt="" className="h-9 w-auto" />
        <div>
          <div className="text-sm font-extrabold text-white leading-tight">Board Portal</div>
          <div className="text-[11px] text-amber-400">{session?.org?.name || 'Life Recovery Society'}</div>
        </div>
      </Link>
      <div className="flex-1 overflow-y-auto py-3">
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 mx-3 px-3 py-2 rounded-lg text-sm font-medium transition ${
                isActive ? 'bg-amber-500/15 text-amber-300' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`
            }
          >
            <n.icon className="w-4 h-4" /> {n.label}
          </NavLink>
        ))}
      </div>
      <div className="border-t border-slate-800 p-4 space-y-2">
        <div className="text-xs">
          <div className="text-white font-semibold truncate">{session?.member?.displayName || authUser?.displayName || authUser?.email}</div>
          <div className="text-slate-400">
            {role ? ROLE_LABELS[role] : 'No board role'}
            {session?.member?.officerTitle ? ` · ${session.member.officerTitle}` : ''}
          </div>
        </div>
        <button onClick={() => signOut(boardAuth)} className="flex items-center gap-2 text-xs text-slate-400 hover:text-white">
          <LogOut className="w-3.5 h-3.5" /> Sign out
        </button>
        <Link to="/" className="block text-[11px] text-slate-500 hover:text-slate-300">
          ← Back to public website
        </Link>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      <aside className="hidden lg:block w-64 shrink-0 bg-slate-900 border-r border-slate-800 sticky top-0 h-screen">{sidebar}</aside>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setOpen(false)}>
          <aside className="w-64 h-full bg-slate-900 border-r border-slate-800" onClick={(e) => e.stopPropagation()}>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur border-b border-slate-800 flex items-center justify-between px-4 lg:px-8 h-14">
          <button className="lg:hidden text-slate-300" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="text-xs text-slate-500 hidden sm:block">Private · Zero-PHI governance workspace</div>
          <Link to="/board/notifications" className="relative text-slate-300 hover:text-white" aria-label="Notifications">
            <Bell className="w-5 h-5" />
            {(session?.unreadNotifications || 0) > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-amber-500 text-slate-950 text-[10px] font-bold rounded-full px-1.5">
                {session?.unreadNotifications}
              </span>
            )}
          </Link>
        </header>
        <main className="px-4 lg:px-8 py-6 max-w-6xl space-y-4">
          {authUser && !authUser.emailVerified && authUser.providerData.some((p) => p.providerId === 'password') && (
            <Alert kind="warning">
              Please verify your email address to accept invitations and sign documents.{' '}
              <button
                className="underline"
                onClick={async () => {
                  await sendEmailVerification(authUser);
                  setVerifySent(true);
                }}
              >
                {verifySent ? 'Verification email sent' : 'Resend verification email'}
              </button>
            </Alert>
          )}
          {governance?.legalReviewStatus === 'pending' && (
            <div className="flex items-start gap-2 text-xs bg-amber-950/30 border border-amber-800/60 text-amber-200 rounded-lg px-3 py-2">
              <Scale className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Voting rules pending legal review.</strong> Quorum, electronic voting, and written-consent defaults are conservative
                placeholders until counsel confirms them against ORC Chapter 1702 and the bylaws.
              </span>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
