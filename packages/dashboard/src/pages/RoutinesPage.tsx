import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Play, Plus, Trash2 } from 'lucide-react';
import type { CommandResponse, RoutineStep } from '@siri-command/shared';
import { api } from '../lib/api';
import { toolLabel } from '../lib/format';
import { ActionList, Empty, ErrorNote, Loading, Page } from '../components/ui';

const EXAMPLE = `[
  { "tool": "set_volume", "input": { "level": 30 } },
  { "tool": "launch_app", "input": { "name": "spotify" }, "delayMs": 1000 }
]`;

export default function RoutinesPage() {
  const qc = useQueryClient();
  const routines = useQuery({ queryKey: ['routines'], queryFn: api.routines });
  const [result, setResult] = useState<{ id: string; res: CommandResponse } | null>(null);
  const [creating, setCreating] = useState(false);
  const run = useMutation({ mutationFn: api.runRoutine, onSuccess: (res, id) => setResult({ id, res }) });
  const remove = useMutation({ mutationFn: api.deleteRoutine, onSuccess: () => qc.invalidateQueries({ queryKey: ['routines'] }) });

  return (
    <Page
      title="Routines"
      subtitle="Named sequences of actions. Say a routine's name or a trigger phrase, or press Run."
      actions={
        <button className="btn-primary" onClick={() => setCreating((c) => !c)}>
          <Plus size={16} /> New routine
        </button>
      }
    >
      {creating && <RoutineEditor onDone={() => setCreating(false)} />}
      <ErrorNote error={routines.error ?? run.error ?? remove.error} />
      {routines.isLoading ? (
        <Loading />
      ) : !routines.data?.length ? (
        <Empty>No routines. Create one here, or ask JARVIS: “make a routine called morning that…”.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {routines.data.map((r) => (
            <div key={r.id} className="panel flex flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-medium capitalize text-white">{r.name}</h3>
                  {r.description && <p className="text-sm text-slate-400">{r.description}</p>}
                </div>
                <button className="btn-ghost p-1.5 hover:text-rose-300" onClick={() => confirm(`Delete "${r.name}"?`) && remove.mutate(r.id)} title="Delete">
                  <Trash2 size={15} />
                </button>
              </div>
              <ol className="list-inside list-decimal space-y-0.5 text-xs text-slate-400">
                {r.steps.map((s, i) => (
                  <li key={i}>
                    <span className="text-slate-300">{toolLabel(s.tool)}</span> <span className="font-mono text-slate-500">{JSON.stringify(s.input)}</span>
                  </li>
                ))}
              </ol>
              {r.triggers.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {r.triggers.map((t) => (
                    <span key={t} className="chip bg-white/5 text-slate-400">
                      “{t}”
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-auto flex items-center gap-3">
                <button className="btn-primary" disabled={run.isPending} onClick={() => run.mutate(r.id)}>
                  {run.isPending && run.variables === r.id ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Run
                </button>
              </div>
              {result?.id === r.id && <ActionList actions={result.res.actions.filter((a) => a.tool !== 'run_routine')} />}
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}

function RoutineEditor({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggers, setTriggers] = useState('');
  const [steps, setSteps] = useState(EXAMPLE);
  const tools = useQuery({ queryKey: ['tools'], queryFn: api.tools });
  const parsed = useMemo(() => {
    try {
      const v = JSON.parse(steps) as RoutineStep[];
      return Array.isArray(v) ? { ok: true as const, v } : { ok: false as const, error: 'Steps must be a JSON array.' };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  }, [steps]);
  const save = useMutation({
    mutationFn: () =>
      api.saveRoutine({
        name: name.trim(),
        description: description.trim(),
        triggers: triggers.split(',').map((t) => t.trim()).filter(Boolean),
        steps: parsed.ok ? parsed.v : [],
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['routines'] });
      onDone();
    },
  });

  return (
    <div className="panel space-y-3 p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <input className="input" placeholder="Name, e.g. morning" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" placeholder="Trigger phrases, comma separated" value={triggers} onChange={(e) => setTriggers(e.target.value)} />
      </div>
      <input className="input" placeholder="What it does" value={description} onChange={(e) => setDescription(e.target.value)} />
      <textarea className="input h-40 font-mono text-xs" value={steps} onChange={(e) => setSteps(e.target.value)} spellCheck={false} />
      {!parsed.ok && <p className="text-xs text-rose-300">{parsed.error}</p>}
      <ErrorNote error={save.error} />
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">Available tools</summary>
        <p className="mt-2 font-mono leading-relaxed">{tools.data?.map((t) => t.name).join(', ')}</p>
      </details>
      <div className="flex gap-2">
        <button className="btn-primary" disabled={!parsed.ok || name.trim().length < 2 || save.isPending} onClick={() => save.mutate()}>
          Save routine
        </button>
        <button className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}
