import { useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import { setApiKey } from '../lib/api';
import Orb from './Orb';

export default function KeyGate({ rejected }: { rejected: boolean }) {
  const [key, setKey] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (key.trim()) setApiKey(key.trim());
  };
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="panel w-full max-w-md space-y-5 p-8">
        <div className="flex items-center gap-3">
          <Orb />
          <div>
            <h1 className="text-xl font-semibold tracking-wide text-white">JARVIS</h1>
            <p className="text-sm text-slate-400">Enter your access key to continue.</p>
          </div>
        </div>
        {rejected && <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-300">That key was rejected. Check SIRI_API_KEY in your .env file.</p>}
        <label className="block space-y-2">
          <span className="text-xs uppercase tracking-wider text-slate-400">Access key</span>
          <input className="input font-mono" type="password" autoFocus value={key} onChange={(e) => setKey(e.target.value)} placeholder="SIRI_API_KEY from .env" />
        </label>
        <button className="btn-primary w-full" disabled={!key.trim()}>
          <KeyRound size={16} /> Unlock
        </button>
        <p className="text-xs leading-relaxed text-slate-500">The key is stored only in this browser. Find it in the project's .env file (SIRI_API_KEY), or run <code className="text-slate-400">pnpm setup</code> to create one.</p>
      </form>
    </div>
  );
}
