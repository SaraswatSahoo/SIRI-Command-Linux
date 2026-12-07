import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { ActionRecord } from '@siri-command/shared';
import { toolLabel } from '../lib/format';

export function Page({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-5 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="panel p-8 text-center text-sm text-slate-500">{children}</div>;
}

export function Loading() {
  return (
    <div className="flex justify-center p-10 text-slate-500">
      <Loader2 className="animate-spin" />
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{(error as Error).message}</div>;
}

export function ActionList({ actions, compact = false }: { actions: ActionRecord[]; compact?: boolean }) {
  if (!actions.length) return null;
  return (
    <ul className={clsx('space-y-1', compact ? 'text-[11px]' : 'text-xs')}>
      {actions.map((a, i) => (
        <li key={i} className="flex items-start gap-1.5 text-slate-400">
          {a.ok ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-400" /> : <XCircle size={13} className="mt-0.5 shrink-0 text-rose-400" />}
          <span>
            <span className="font-medium text-slate-300">{toolLabel(a.tool)}</span>
            {a.summary && <span className="text-slate-500"> — {a.summary}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Meter({ label, value, detail, warn = 80 }: { label: string; value: number | null; detail?: string; warn?: number }) {
  const v = value ?? 0;
  return (
    <div className="panel space-y-3 p-5">
      <div className="flex items-baseline justify-between">
        <span className="text-xs uppercase tracking-wider text-slate-400">{label}</span>
        <span className="text-2xl font-semibold tabular-nums text-white">{value === null ? '—' : `${Math.round(v)}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
        <div className={clsx('h-full rounded-full transition-all duration-700', v >= warn ? 'bg-amber-400' : 'bg-sky-400')} style={{ width: `${Math.min(100, v)}%` }} />
      </div>
      {detail && <div className="text-xs text-slate-500">{detail}</div>}
    </div>
  );
}
