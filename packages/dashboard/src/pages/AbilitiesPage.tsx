import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { ToolInfo } from '@siri-command/shared';
import { api } from '../lib/api';
import { toolLabel } from '../lib/format';
import { ErrorNote, Loading, Page } from '../components/ui';

const RISK = {
  safe: { icon: ShieldCheck, label: 'Runs immediately', className: 'text-emerald-400' },
  confirm: { icon: ShieldAlert, label: 'Asks you first', className: 'text-amber-400' },
  depends: { icon: ShieldQuestion, label: 'Asks first for risky variants', className: 'text-sky-400' },
} as const;

export default function AbilitiesPage() {
  const tools = useQuery({ queryKey: ['tools'], queryFn: api.tools, staleTime: Infinity });
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const map = new Map<string, ToolInfo[]>();
    const needle = q.toLowerCase();
    for (const t of tools.data ?? []) {
      if (needle && !`${t.name} ${t.description} ${t.group}`.toLowerCase().includes(needle)) continue;
      map.set(t.group, [...(map.get(t.group) ?? []), t]);
    }
    return [...map.entries()];
  }, [tools.data, q]);

  return (
    <Page title="Abilities" subtitle={`${tools.data?.length ?? '…'} things JARVIS can do on this laptop, plus web search and conversation.`}>
      <div className="flex flex-wrap gap-4 text-xs text-slate-400">
        {Object.values(RISK).map(({ icon: Icon, label, className }) => (
          <span key={label} className="flex items-center gap-1.5">
            <Icon size={14} className={className} /> {label}
          </span>
        ))}
      </div>
      <div className="relative">
        <Search size={16} className="absolute left-3.5 top-3 text-slate-500" />
        <input className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search abilities…" />
      </div>
      <ErrorNote error={tools.error} />
      {tools.isLoading && <Loading />}
      {groups.map(([group, list]) => (
        <section key={group} className="space-y-2">
          <h2 className="text-xs font-medium uppercase tracking-wider text-slate-500">{group}</h2>
          <div className="grid gap-2 md:grid-cols-2">
            {list.map((t) => {
              const r = RISK[t.risk];
              return (
                <div key={t.name} className="panel flex gap-3 p-4">
                  <r.icon size={16} className={`mt-0.5 shrink-0 ${r.className}`} />
                  <div>
                    <div className="text-sm font-medium capitalize text-slate-200">{toolLabel(t.name)}</div>
                    <p className="text-xs leading-relaxed text-slate-400">{t.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </Page>
  );
}
