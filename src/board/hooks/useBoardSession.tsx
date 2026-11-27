import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { boardAuth } from '../firebaseClient';
import { boardFetch, errorMessage } from '../api';
import type { BoardRole } from '../../shared/board/constants';
import { OFFICER_ROLES } from '../../shared/board/constants';
import type { BoardMember, GovernanceSettings } from '../../shared/board/types';

export interface BoardSessionData {
  user: { uid: string; email: string; emailVerified: boolean; name: string };
  isSuperAdmin: boolean;
  organizationId: string;
  orgExists: boolean;
  member: (BoardMember & { id: string }) | null;
  effectiveRole: BoardRole | null;
  pendingInvite: { role: BoardRole; displayName: string } | null;
  org: {
    name: string;
    legalName: string;
    state: string;
    timezone: string;
    governance: GovernanceSettings;
    ai: { enabled: boolean };
    transcription: { enabled: boolean };
    legalHold: boolean;
  } | null;
  unreadNotifications: number | null;
}

interface BoardSessionValue {
  authUser: User | null;
  authLoading: boolean;
  session: BoardSessionData | null;
  sessionLoading: boolean;
  sessionError: string | null;
  refresh: () => Promise<void>;
  role: BoardRole | null;
  isOfficer: boolean;
  isChairOrAdmin: boolean;
  isActiveMember: boolean;
}

const Ctx = createContext<BoardSessionValue | null>(null);

export const BoardSessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [session, setSession] = useState<BoardSessionData | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(boardAuth, (u) => {
        setAuthUser(u);
        setAuthLoading(false);
        if (!u) setSession(null);
      }),
    []
  );

  const refresh = useCallback(async () => {
    if (!boardAuth.currentUser) return;
    setSessionLoading(true);
    setSessionError(null);
    try {
      setSession(await boardFetch<BoardSessionData>('board-session'));
    } catch (err) {
      setSessionError(errorMessage(err));
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authUser) void refresh();
  }, [authUser, refresh]);

  const value = useMemo<BoardSessionValue>(() => {
    const role = session?.effectiveRole ?? null;
    return {
      authUser,
      authLoading,
      session,
      sessionLoading,
      sessionError,
      refresh,
      role,
      isOfficer: role ? OFFICER_ROLES.includes(role) : false,
      isChairOrAdmin: role === 'admin' || role === 'board_chair',
      isActiveMember: Boolean(session?.member),
    };
  }, [authUser, authLoading, session, sessionLoading, sessionError, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useBoardSession(): BoardSessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBoardSession must be used inside BoardSessionProvider');
  return v;
}
