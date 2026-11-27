import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { ShieldCheck, LogIn } from 'lucide-react';
import { boardAuth, googleProvider } from '../firebaseClient';
import { Alert, Button, Field, inputCls } from './ui';

function friendly(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code.includes('popup-closed')) return 'Sign-in window was closed.';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found'))
    return 'Email or password is incorrect.';
  if (code.includes('email-already-in-use')) return 'An account with this email already exists. Sign in instead.';
  if (code.includes('weak-password')) return 'Password must be at least 8 characters.';
  if (code.includes('unauthorized-domain'))
    return 'This website is not yet authorized for sign-in. The owner must add liferecoverysociety.org to Firebase Authentication → Authorized domains.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Please wait a few minutes.';
  return (err as Error)?.message || 'Sign-in failed.';
}

export const BoardLogin: React.FC = () => {
  const [mode, setMode] = useState<'signin' | 'create'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const withBusy = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (err) {
      setError(friendly(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <img src="/assets/lrs-logo.png" alt="Life Recovery Society" className="h-16 mx-auto mb-3" />
          <h1 className="text-2xl font-extrabold text-white">Board Portal</h1>
          <p className="text-sm text-slate-400 mt-1">Life Recovery Society — private board governance</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          {info && <Alert kind="success">{info}</Alert>}
          <Button
            variant="secondary"
            className="w-full"
            loading={busy}
            onClick={() => withBusy(async () => void (await signInWithPopup(boardAuth, googleProvider)))}
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="" className="w-4 h-4" />
            Continue with Google
          </Button>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="flex-1 h-px bg-slate-800" /> or use email <span className="flex-1 h-px bg-slate-800" />
          </div>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void withBusy(async () => {
                if (mode === 'signin') {
                  await signInWithEmailAndPassword(boardAuth, email.trim(), password);
                } else {
                  if (password.length < 8) throw Object.assign(new Error(), { code: 'weak-password' });
                  const cred = await createUserWithEmailAndPassword(boardAuth, email.trim(), password);
                  if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
                  await sendEmailVerification(cred.user);
                  setInfo('Account created. Check your email for a verification link, then return here.');
                }
              });
            }}
          >
            {mode === 'create' && (
              <Field label="Full name">
                <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </Field>
            )}
            <Field label="Email">
              <input className={inputCls} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <Field label="Password">
              <input
                className={inputCls}
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              />
            </Field>
            <Button type="submit" className="w-full" loading={busy}>
              <LogIn className="w-4 h-4" /> {mode === 'signin' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
          <div className="flex justify-between text-xs">
            <button className="text-amber-400 hover:text-amber-300" onClick={() => setMode(mode === 'signin' ? 'create' : 'signin')}>
              {mode === 'signin' ? 'First time? Create an account' : 'Have an account? Sign in'}
            </button>
            {mode === 'signin' && (
              <button
                className="text-slate-400 hover:text-slate-200"
                onClick={() =>
                  withBusy(async () => {
                    if (!email.trim()) throw new Error('Enter your email above first.');
                    await sendPasswordResetEmail(boardAuth, email.trim());
                    setInfo('Password reset email sent.');
                  })
                }
              >
                Forgot password?
              </button>
            )}
          </div>
        </div>
        <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 mt-4">
          <ShieldCheck className="w-3.5 h-3.5" /> Uses the shared Life Recovery ecosystem sign-in. Board members only.
        </p>
      </div>
    </div>
  );
};
