import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Check, Mic, RotateCcw, SendHorizontal, ShieldAlert, Volume2, VolumeX, X } from 'lucide-react';
import type { ActionRecord, CommandResponse, PendingConfirmationInfo } from '@siri-command/shared';
import { api } from '../lib/api';
import { useLive } from '../lib/live';
import { clock } from '../lib/format';
import Orb from '../components/Orb';
import { ActionList } from '../components/ui';

const SESSION = 'dashboard';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  actions?: ActionRecord[];
  status?: CommandResponse['status'];
  handledBy?: CommandResponse['handledBy'];
}

const SUGGESTIONS = [
  "How's my laptop doing?",
  "I'm going to code",
  'Play some lofi on YouTube',
  'Remind me to stretch in 30 minutes',
  "What's on my screen?",
  "I've had a rough day",
];

function speak(text: string) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.03;
  window.speechSynthesis.speak(u);
}

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
  stop: () => void;
};

function getRecognizer(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

export default function ChatPage() {
  const qc = useQueryClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [liveActions, setLiveActions] = useState<ActionRecord[]>([]);
  const [pending, setPending] = useState<PendingConfirmationInfo | null>(null);
  const [voice, setVoice] = useState(() => localStorage.getItem('jarvis.speak') === '1');
  const [listening, setListening] = useState(false);
  const inflight = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognizer = useRef<SpeechRecognitionLike | null>(null);

  // Restore the recent dashboard conversation and any pending question.
  const history = useQuery({ queryKey: ['history', 'chat'], queryFn: () => api.history(40), staleTime: Infinity });
  useEffect(() => {
    if (!history.data || messages.length) return;
    const restored = history.data
      .filter((h) => h.sessionId === SESSION && h.command)
      .slice(0, 12)
      .reverse()
      .flatMap<Message>((h) => [
        { id: `${h.id}-u`, role: 'user', text: h.command, at: h.createdAt },
        { id: `${h.id}-a`, role: 'assistant', text: h.reply, at: h.createdAt, actions: h.actions, status: h.status, handledBy: h.handledBy },
      ]);
    setMessages(restored);
    api
      .pending(SESSION)
      .then((p) => setPending(p.pending))
      .catch(() => {});
  }, [history.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, liveActions, busy, pending]);

  useLive('command:started', (d) => {
    if (d.sessionId === SESSION && d.source === 'dashboard') inflight.current = d.id;
  });
  useLive('command:action', (d) => {
    if (d.id === inflight.current) setLiveActions((a) => [...a, d.action]);
  });

  const send = async (text: string, confirm?: boolean) => {
    if (busy) return;
    const shown = text.trim() || (confirm === true ? 'Yes, go ahead.' : confirm === false ? 'No, cancel that.' : '');
    if (!shown) return;
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: 'user', text: shown, at: new Date().toISOString() }]);
    setInput('');
    setBusy(true);
    setLiveActions([]);
    setPending(null);
    try {
      const res = await api.command(confirm === undefined ? text.trim() : '', { sessionId: SESSION, confirm });
      setMessages((m) => [
        ...m,
        { id: res.id, role: 'assistant', text: res.reply, at: res.timestamp, actions: res.actions, status: res.status, handledBy: res.handledBy },
      ]);
      setPending(res.confirmation ?? null);
      if (voice) speak(res.reply);
      void qc.invalidateQueries({ queryKey: ['history'], refetchType: 'none' });
    } catch (err) {
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: 'assistant', text: (err as Error).message, at: new Date().toISOString(), status: 'error' }]);
    } finally {
      inflight.current = null;
      setLiveActions([]);
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  const newChat = async () => {
    await api.resetSession(SESSION).catch(() => {});
    setMessages([]);
    setPending(null);
  };

  const toggleVoice = () => {
    const next = !voice;
    setVoice(next);
    localStorage.setItem('jarvis.speak', next ? '1' : '0');
    if (!next) window.speechSynthesis?.cancel();
  };

  const Recognizer = getRecognizer();
  const listen = () => {
    if (!Recognizer) return;
    if (listening) {
      recognizer.current?.stop();
      return;
    }
    const r = new Recognizer();
    r.lang = navigator.language || 'en-US';
    r.interimResults = false;
    r.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript ?? '';
      if (said) void send(said);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognizer.current = r;
    setListening(true);
    r.start();
  };

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col">
      <div className="flex items-center justify-between px-5 pt-5">
        <div className="flex items-center gap-3">
          <Orb active={busy} />
          <div>
            <div className="text-sm font-medium text-white">{busy ? 'Working on it…' : 'At your service'}</div>
            <div className="text-xs text-slate-500">Ask, chat, or tell me what to do on your laptop.</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button className="btn-ghost" onClick={toggleVoice} title={voice ? 'Stop speaking replies' : 'Speak replies aloud'}>
            {voice ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
          <button className="btn-ghost" onClick={newChat} title="Start a new conversation">
            <RotateCcw size={16} />
            <span className="hidden sm:inline">New chat</span>
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-6">
        {!messages.length && !busy && (
          <div className="flex flex-col items-center gap-6 pt-12 text-center">
            <Orb size={72} />
            <div>
              <h2 className="text-lg font-medium text-white">Good to see you.</h2>
              <p className="text-sm text-slate-400">Try one of these, or just talk to me.</p>
            </div>
            <div className="flex max-w-xl flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => void send(s)} className="rounded-full border border-white/10 px-3.5 py-1.5 text-sm text-slate-300 transition hover:border-sky-500/40 hover:text-white">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={clsx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div
              className={clsx(
                'max-w-[85%] space-y-2 rounded-2xl px-4 py-3',
                m.role === 'user' ? 'rounded-br-md bg-sky-500/15 text-sky-50' : 'panel rounded-bl-md',
                m.status === 'error' && 'border-rose-500/20',
              )}
            >
              <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{m.text}</p>
              {m.actions && <ActionList actions={m.actions} compact />}
              <div className="flex items-center gap-2 text-[10px] text-slate-500">
                <span>{clock(m.at)}</span>
                {m.handledBy === 'offline' && <span className="chip bg-amber-500/10 text-amber-300">offline</span>}
              </div>
            </div>
          </div>
        ))}

        {busy && (
          <div className="panel max-w-[85%] space-y-2 rounded-2xl rounded-bl-md px-4 py-3">
            <div className="flex gap-1.5 py-1">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </div>
            <ActionList actions={liveActions} compact />
          </div>
        )}

        {pending && !busy && (
          <div className="panel space-y-3 border-amber-500/25 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-200">
              <ShieldAlert size={16} /> Needs your approval
            </div>
            <ul className="list-inside list-disc text-sm text-slate-300">
              {pending.actions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button className="btn-primary" onClick={() => void send('', true)}>
                <Check size={16} /> Approve
              </button>
              <button className="btn-danger" onClick={() => void send('', false)}>
                <X size={16} /> Cancel
              </button>
            </div>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <form onSubmit={submit} className="p-4">
        <div className="panel flex items-end gap-2 p-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            rows={1}
            autoFocus
            placeholder={pending ? 'Say yes or no, or ask something else…' : 'Message JARVIS…'}
            className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] text-slate-100 outline-none placeholder:text-slate-500"
          />
          {Recognizer && (
            <button type="button" onClick={listen} className={clsx('btn-ghost h-11 w-11 p-0', listening && 'text-rose-400')} title="Dictate (uses your browser's speech recognition)">
              <Mic size={18} className={clsx(listening && 'animate-pulse')} />
            </button>
          )}
          <button className="btn-primary h-11 w-11 p-0" disabled={busy || !input.trim()} title="Send">
            <SendHorizontal size={18} />
          </button>
        </div>
      </form>
    </div>
  );
}
