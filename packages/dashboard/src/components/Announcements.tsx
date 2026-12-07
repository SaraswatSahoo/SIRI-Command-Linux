import { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import type { Announcement } from '@siri-command/shared';
import { useLive } from '../lib/live';

/** Reminders and alerts JARVIS raises on its own, shown as toasts. */
export default function Announcements() {
  const [items, setItems] = useState<Announcement[]>([]);
  useLive('assistant:announce', (a) => {
    setItems((list) => [...list.slice(-3), a]);
    setTimeout(() => setItems((list) => list.filter((x) => x.id !== a.id)), 15_000);
  });
  if (!items.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {items.map((a) => (
        <div key={a.id} className="panel pointer-events-auto flex items-start gap-3 border-sky-500/20 p-4 shadow-2xl">
          <BellRing size={18} className="mt-0.5 shrink-0 text-sky-400" />
          <p className="flex-1 text-sm text-slate-200">{a.text}</p>
          <button className="text-slate-500 hover:text-slate-300" onClick={() => setItems((l) => l.filter((x) => x.id !== a.id))} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
