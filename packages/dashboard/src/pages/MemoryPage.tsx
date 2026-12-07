import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Memory } from '@siri-command/shared';
import { api } from '../lib/api';
import { timeAgo } from '../lib/format';
import { Empty, ErrorNote, Loading, Page } from '../components/ui';

const CATEGORIES = ['fact', 'preference', 'person', 'project', 'routine', 'feeling', 'other'];

export default function MemoryPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState('');
  const [category, setCategory] = useState('fact');
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const list = useQuery({ queryKey: ['memories', q], queryFn: () => api.memories(q) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['memories'] });
  const add = useMutation({ mutationFn: () => api.addMemory(draft.trim(), category), onSuccess: () => (setDraft(''), refresh()) });
  const update = useMutation({ mutationFn: (m: { id: number; text: string }) => api.updateMemory(m.id, m.text), onSuccess: () => (setEditing(null), refresh()) });
  const remove = useMutation({ mutationFn: api.deleteMemory, onSuccess: refresh });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim().length >= 2) add.mutate();
  };

  return (
    <Page title="Memory" subtitle="What JARVIS remembers about you. It learns these from conversation; you can also edit them here.">
      <form onSubmit={submit} className="panel flex flex-col gap-2 p-3 sm:flex-row">
        <input className="input flex-1" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Teach me something, e.g. “I prefer lofi while coding”" maxLength={500} />
        <select className="input sm:w-36" value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button className="btn-primary" disabled={draft.trim().length < 2 || add.isPending}>
          <Plus size={16} /> Remember
        </button>
      </form>
      <ErrorNote error={add.error ?? update.error ?? remove.error ?? list.error} />
      <div className="relative">
        <Search size={16} className="absolute left-3.5 top-3 text-slate-500" />
        <input className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search memories…" />
      </div>
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty>{q ? 'No memories match that.' : "Nothing yet. Tell JARVIS about yourself and it'll remember."}</Empty>
      ) : (
        <ul className="panel divide-y divide-white/5">
          {list.data.map((m: Memory) => (
            <li key={m.id} className="flex items-start gap-3 px-5 py-3.5">
              <span className="chip mt-0.5 shrink-0 bg-sky-500/10 text-sky-300">{m.category}</span>
              {editing?.id === m.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    update.mutate(editing);
                  }}
                >
                  <input className="input" autoFocus value={editing.text} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} />
                  <button className="btn-primary">Save</button>
                  <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex-1">
                    <p className="text-sm text-slate-200">{m.content}</p>
                    <p className="text-[11px] text-slate-500">{timeAgo(m.updatedAt)}</p>
                  </div>
                  <button className="btn-ghost p-1.5" onClick={() => setEditing({ id: m.id, text: m.content })} title="Edit">
                    <Pencil size={14} />
                  </button>
                  <button className="btn-ghost p-1.5 hover:text-rose-300" onClick={() => confirm('Forget this?') && remove.mutate(m.id)} title="Forget">
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
