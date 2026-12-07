import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BatteryCharging, BatteryMedium, Bell, Clock, Loader2, Thermometer, X } from 'lucide-react';
import type { SystemMetrics } from '@siri-command/shared';
import { api } from '../lib/api';
import { useLive } from '../lib/live';
import { bytes, duration, timeAgo, timeUntil } from '../lib/format';
import { ActionList, Empty, ErrorNote, Meter, Page } from '../components/ui';

export default function OverviewPage() {
  const qc = useQueryClient();
  const initial = useQuery({ queryKey: ['metrics'], queryFn: api.metrics });
  const [live, setLive] = useState<SystemMetrics | null>(null);
  useLive('metrics:update', setLive);
  const m = live ?? initial.data;

  const reminders = useQuery({ queryKey: ['reminders'], queryFn: api.reminders, refetchInterval: 30_000 });
  const history = useQuery({ queryKey: ['history', 'recent'], queryFn: () => api.history(8), refetchInterval: 15_000 });
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: api.jobs, refetchInterval: 10_000 });
  const cancel = useMutation({ mutationFn: api.cancelReminder, onSuccess: () => qc.invalidateQueries({ queryKey: ['reminders'] }) });

  return (
    <Page title="Overview" subtitle="Your laptop at a glance.">
      <ErrorNote error={initial.error} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Meter label="CPU" value={m ? m.cpu : null} />
        <Meter label="Memory" value={m ? m.memory.percent : null} detail={m ? `${bytes(m.memory.used)} of ${bytes(m.memory.total)}` : undefined} />
        <Meter label="Disk" value={m ? m.disk.percent : null} detail={m ? `${bytes(m.disk.total - m.disk.used)} free` : undefined} warn={90} />
        <div className="panel space-y-3 p-5">
          <span className="text-xs uppercase tracking-wider text-slate-400">Power</span>
          {m?.battery ? (
            <div className="flex items-center gap-2 text-2xl font-semibold text-white">
              {m.battery.charging ? <BatteryCharging className="text-emerald-400" /> : <BatteryMedium className={m.battery.percent <= 20 ? 'text-amber-400' : 'text-sky-400'} />}
              {m.battery.percent}%
            </div>
          ) : (
            <div className="text-sm text-slate-500">No battery</div>
          )}
          <div className="flex gap-4 text-xs text-slate-500">
            {m?.temperature != null && (
              <span className="flex items-center gap-1">
                <Thermometer size={13} /> {Math.round(m.temperature)}°C
              </span>
            )}
            {m && (
              <span className="flex items-center gap-1">
                <Clock size={13} /> up {duration(m.uptimeSeconds)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-medium text-white">
            <Bell size={16} className="text-sky-400" /> Upcoming reminders
          </h2>
          {reminders.data?.upcoming.length ? (
            <ul className="divide-y divide-white/5">
              {reminders.data.upcoming.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="text-sm text-slate-200">{r.message}</div>
                    <div className="text-xs text-slate-500">{timeUntil(r.dueAt)}</div>
                  </div>
                  <button className="btn-ghost p-1.5" onClick={() => cancel.mutate(r.id)} title="Cancel reminder">
                    <X size={15} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nothing scheduled. Try “remind me to call mom at 7”.</p>
          )}
        </section>

        <section className="panel p-5">
          <h2 className="mb-4 text-sm font-medium text-white">Recent requests</h2>
          {history.data?.length ? (
            <ul className="space-y-3">
              {history.data.map((h) => (
                <li key={h.id} className="space-y-1">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="truncate text-slate-200">“{h.command}”</span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {h.source} · {timeAgo(h.createdAt)}
                    </span>
                  </div>
                  <ActionList actions={h.actions.slice(0, 3)} compact />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No requests yet.</p>
          )}
        </section>
      </div>

      {jobs.data && jobs.data.length > 0 && (
        <section className="panel p-5">
          <h2 className="mb-3 text-sm font-medium text-white">Background jobs</h2>
          <ul className="space-y-2 text-sm">
            {jobs.data.map((j) => (
              <li key={j.id} className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-300">
                  {j.status === 'running' && <Loader2 size={14} className="animate-spin text-sky-400" />}
                  {j.title}
                </span>
                <span className={j.status === 'failed' ? 'text-rose-300' : j.status === 'succeeded' ? 'text-emerald-300' : 'text-slate-400'}>{j.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!m && !initial.error && <Empty>Loading system metrics…</Empty>}
    </Page>
  );
}
