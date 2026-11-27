import React, { useState } from 'react';
import { signOut } from 'firebase/auth';
import { ShieldAlert, UserCheck, Rocket } from 'lucide-react';
import { boardAuth } from '../firebaseClient';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { ROLE_LABELS } from '../../shared/board/constants';
import { Alert, Button, useAction } from '../components/ui';

/** Shown to signed-in users who are not (yet) active members: accept invite, bootstrap (super admin), or no access. */
export const AccessGate: React.FC = () => {
  const { session, authUser, refresh } = useBoardSession();
  const { busy, error, run } = useAction();
  const [done, setDone] = useState(false);

  const box = (children: React.ReactNode) => (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
        {children}
        {error && <Alert kind="error">{error}</Alert>}
        <button onClick={() => signOut(boardAuth)} className="text-xs text-slate-400 hover:text-white">
          Sign out ({authUser?.email})
        </button>
      </div>
    </div>
  );

  if (session?.isSuperAdmin && !session.orgExists) {
    return box(
      <>
        <div className="flex items-center gap-2 text-amber-300 font-bold">
          <Rocket className="w-5 h-5" /> Set up the board portal
        </div>
        <p className="text-sm text-slate-300">
          You are signed in as the ecosystem super admin. Create the <strong>Life Recovery Society</strong> board organization
          (<code>lrs</code>) and make yourself its first admin. This is safe to run more than once.
        </p>
        <Button
          loading={busy}
          onClick={() =>
            run(async () => {
              await boardFetch('board-org?action=bootstrap', {
                body: { name: 'Life Recovery Society', legalName: 'Life Recovery Society' },
              });
              setDone(true);
              await refresh();
            })
          }
        >
          Create board organization
        </Button>
        {done && <Alert kind="success">Board created.</Alert>}
      </>
    );
  }

  if (session?.pendingInvite) {
    return box(
      <>
        <div className="flex items-center gap-2 text-emerald-300 font-bold">
          <UserCheck className="w-5 h-5" /> You're invited
        </div>
        <p className="text-sm text-slate-300">
          You have been invited to join the board as <strong>{ROLE_LABELS[session.pendingInvite.role]}</strong>.
        </p>
        {!session.user.emailVerified && (
          <Alert kind="warning">Verify your email address first (check your inbox), then reload this page.</Alert>
        )}
        <Button
          loading={busy}
          disabled={!session.user.emailVerified}
          onClick={() =>
            run(async () => {
              await boardFetch('board-accept-invite', { body: {} });
              await refresh();
            })
          }
        >
          Accept invitation
        </Button>
      </>
    );
  }

  return box(
    <>
      <div className="flex items-center gap-2 text-red-300 font-bold">
        <ShieldAlert className="w-5 h-5" /> Board members only
      </div>
      <p className="text-sm text-slate-300">
        You are signed in as <strong>{authUser?.email}</strong>, but you are not a member of this board. If you should have access, ask the
        board chair to send an invitation to this email address.
      </p>
      <Button variant="secondary" onClick={() => void refresh()}>
        Check again
      </Button>
    </>
  );
};
