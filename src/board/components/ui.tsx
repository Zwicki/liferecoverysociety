import React, { useState } from 'react';
import { Loader2, X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { errorMessage } from '../api';

export const Card: React.FC<{ title?: React.ReactNode; actions?: React.ReactNode; className?: string; children: React.ReactNode }> = ({
  title,
  actions,
  className = '',
  children,
}) => (
  <section className={`bg-slate-900 border border-slate-800 rounded-2xl ${className}`}>
    {(title || actions) && (
      <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800">
        <h2 className="text-sm font-bold text-white">{title}</h2>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
    )}
    <div className="p-5">{children}</div>
  </section>
);

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
const VARIANTS: Record<BtnVariant, string> = {
  primary: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
  secondary: 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700',
  danger: 'bg-red-600 hover:bg-red-500 text-white',
  ghost: 'hover:bg-slate-800 text-slate-300',
  success: 'bg-emerald-600 hover:bg-emerald-500 text-white',
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean; size?: 'sm' | 'md' | 'lg' }
> = ({ variant = 'primary', loading, size = 'md', className = '', children, disabled, ...rest }) => (
  <button
    {...rest}
    disabled={disabled || loading}
    className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${
      size === 'sm' ? 'px-2.5 py-1.5 text-xs' : size === 'lg' ? 'px-5 py-3 text-base' : 'px-3.5 py-2 text-sm'
    } ${VARIANTS[variant]} ${className}`}
  >
    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
    {children}
  </button>
);

const BADGE: Record<string, string> = {
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  red: 'bg-red-500/15 text-red-300 border-red-500/30',
  blue: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  slate: 'bg-slate-700/40 text-slate-300 border-slate-600',
  purple: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
};
export const Badge: React.FC<{ color?: keyof typeof BADGE; children: React.ReactNode }> = ({ color = 'slate', children }) => (
  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${BADGE[color]}`}>{children}</span>
);

export const Spinner: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div className="flex items-center gap-2 text-slate-400 text-sm py-6 justify-center">
    <Loader2 className="w-4 h-4 animate-spin" /> {label}
  </div>
);

export const Alert: React.FC<{ kind?: 'error' | 'success' | 'info' | 'warning'; children: React.ReactNode; onClose?: () => void }> = ({
  kind = 'info',
  children,
  onClose,
}) => {
  const styles = {
    error: 'bg-red-950/50 border-red-800 text-red-200',
    success: 'bg-emerald-950/50 border-emerald-800 text-emerald-200',
    info: 'bg-sky-950/40 border-sky-800 text-sky-200',
    warning: 'bg-amber-950/40 border-amber-700 text-amber-200',
  }[kind];
  const Icon = kind === 'error' || kind === 'warning' ? AlertTriangle : kind === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`flex items-start gap-2 border rounded-lg px-3 py-2.5 text-sm ${styles}`}>
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <div className="flex-1">{children}</div>
      {onClose && (
        <button onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="Dismiss">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <div className="text-center py-10 px-4">
    <p className="text-slate-300 font-semibold">{title}</p>
    {children && <div className="text-slate-500 text-sm mt-1">{children}</div>}
  </div>
);

export const Modal: React.FC<{ open: boolean; title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }> = ({
  open,
  title,
  onClose,
  children,
  wide,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div
        className={`bg-slate-900 border border-slate-700 rounded-2xl w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} mt-12 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h3 className="font-bold text-white">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block">
    <span className="block text-xs font-semibold text-slate-300 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
  </label>
);

export const inputCls =
  'w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500';

/** Hook for async actions with loading + error + success feedback. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const run = async <T,>(fn: () => Promise<T>, successMsg?: string): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const r = await fn();
      if (successMsg) setSuccess(successMsg);
      return r;
    } catch (err) {
      setError(errorMessage(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, success, setError, setSuccess, run };
}

export function fmtDate(iso?: string | null, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return withTime
    ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : d.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export const PageHeader: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
    <div>
      <h1 className="text-2xl font-extrabold text-white">{title}</h1>
      {subtitle && <p className="text-sm text-slate-400 mt-1">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center gap-2">{actions}</div>}
  </div>
);
