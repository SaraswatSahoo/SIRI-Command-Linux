import { NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Activity, Brain, Gauge, MessageCircle, Settings, Sparkles, Workflow } from 'lucide-react';
import { api } from '../lib/api';
import { useConnected } from '../lib/live';
import Orb from './Orb';
import Announcements from './Announcements';

const NAV = [
  { to: '/', label: 'Talk', icon: MessageCircle, end: true },
  { to: '/overview', label: 'Overview', icon: Gauge },
  { to: '/memory', label: 'Memory', icon: Brain },
  { to: '/routines', label: 'Routines', icon: Workflow },
  { to: '/activity', label: 'Activity', icon: Activity },
  { to: '/abilities', label: 'Abilities', icon: Sparkles },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function Layout() {
  const connected = useConnected();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 30_000 });
  const llmOk = health.data?.llm.configured && !health.data.llm.problem;

  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="flex shrink-0 flex-row items-center gap-1 overflow-x-auto border-b border-white/5 px-3 py-2 md:w-56 md:flex-col md:items-stretch md:border-b-0 md:border-r md:px-3 md:py-5">
        <div className="mr-3 flex items-center gap-2.5 md:mb-6 md:mr-0 md:px-2">
          <Orb size={28} active={connected} />
          <div className="hidden md:block">
            <div className="text-sm font-semibold tracking-[0.2em] text-white">JARVIS</div>
            <div className="text-[11px] text-slate-500">{connected ? 'online' : 'connecting…'}</div>
          </div>
        </div>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              clsx('flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition', isActive ? 'bg-sky-500/10 text-sky-300' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200')
            }
          >
            <Icon size={17} />
            <span className="hidden sm:inline">{label}</span>
          </NavLink>
        ))}
        <div className="mt-auto hidden space-y-1.5 px-2 text-[11px] text-slate-500 md:block">
          <StatusDot ok={connected} label={connected ? 'Live connection' : 'Live updates offline'} />
          <StatusDot ok={Boolean(llmOk)} label={llmOk ? 'Claude connected' : 'Claude not signed in'} />
        </div>
      </aside>
      <main className="min-h-0 flex-1 overflow-y-auto">
        {health.data?.llm.problem && (
          <div className="border-b border-amber-500/20 bg-amber-500/10 px-5 py-2 text-xs text-amber-200">
            {health.data.llm.problem} Simple commands still work offline.
          </div>
        )}
        <Outlet />
      </main>
      <Announcements />
    </div>
  );
}

function StatusDot({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className={clsx('h-1.5 w-1.5 rounded-full', ok ? 'bg-emerald-400' : 'bg-amber-400')} />
      {label}
    </div>
  );
}
