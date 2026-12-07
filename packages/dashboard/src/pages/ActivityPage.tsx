import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CheckCircle2, RotateCw, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { timeAgo, toolLabel } from '../lib/format';
import { useLive } from '../lib/live';
import { ActionList, Empty, ErrorNote, Loading, Page } from '../components/ui';

export default function ActivityPage() {
  const [tab, setTab] = useState<'conversations' | 'actions'>('conversations');
  const qc = useQueryClient();
  const history = useQuery({ queryKey: ['history', 'activity'], queryFn: () => api.history(150), enabled: tab === 'conversations' });
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => api.audit(300), enabled: tab === 'actions' });
  const replay = useMutation({ mutationFn: api.replay, onSuccess: () => qc.invalidateQueries({ queryKey: ['history'] }) });
  useLive('command:completed', () => {
    void qc.invalidateQueries({ queryKey: ['history', 'activity'] });
    void qc.invalidateQueries({ queryKey: ['audit'] });
  });

  return (
    <Page
      title="Activity"
      subtitle="Everything JARVIS was asked and every action it took."
      actions={
        <div className="panel flex p-1">
          {(['conversations', 'actions'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={clsx('rounded-lg px-3 py-1.5 text-sm capitalize', tab === t ? 'bg-sky-500/15 text-sky-300' : 'text-slate-400')}>
              {t}
            </button>
          ))}
        </div>
      }
    >
      <ErrorNote error={history.error ?? audit.error ?? replay.error} />
      {tab === 'conversations' &&
        (history.isLoading ? (
          <Loading />
        ) : !history.data?.length ? (
          <Empty>No requests yet.</Empty>
        ) : (
          <ul className="space-y-3">
            {history.data.map((h) => (
              <li key={h.id} className="panel space-y-2 p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-white">“{h.command || '(confirmation)'}”</p>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-500">
                    <span className="chip bg-white/5">{h.source}</span>
                    {h.handledBy === 'offline' && <span className="chip bg-amber-500/10 text-amber-300">offline</span>}
                    <span>{timeAgo(h.createdAt)}</span>
                    {h.command && (
                      <button className="btn-ghost p-1" title="Run again" disabled={replay.isPending} onClick={() => replay.mutate(h.id)}>
                        <RotateCw size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <p className={clsx('text-sm', h.status === 'error' ? 'text-rose-300' : 'text-slate-300')}>{h.reply}</p>
                <ActionList actions={h.actions} compact />
              </li>
            ))}
          </ul>
        ))}
      {tab === 'actions' &&
        (audit.isLoading ? (
          <Loading />
        ) : !audit.data?.length ? (
          <Empty>No actions yet.</Empty>
        ) : (
          <div className="panel overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">When</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                  <th className="px-4 py-3 text-right font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {audit.data.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{timeAgo(a.timestamp)}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-200">{toolLabel(a.tool)}</div>
                      <div className="max-w-xs truncate font-mono text-slate-500">{JSON.stringify(a.input)}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-start gap-1.5 text-slate-300">
                        {a.ok ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-400" /> : <XCircle size={13} className="mt-0.5 shrink-0 text-rose-400" />}
                        {a.summary}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-500">{a.durationMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </Page>
  );
}
