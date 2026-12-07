import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Eye, EyeOff, LogOut } from 'lucide-react';
import { api, getApiKey, setApiKey } from '../lib/api';
import { ErrorNote, Page } from '../components/ui';

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (label: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    });
  };
  return { copied, copy };
}

export default function SettingsPage() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const [showKey, setShowKey] = useState(false);
  const { copied, copy } = useCopy();
  const key = getApiKey();
  const origin = window.location.origin;
  const endpoint = `${origin}/api/command`;
  const s = settings.data;

  const rows: Array<[string, string]> = s
    ? [
        ['Assistant', s.assistantName + (s.userName ? ` (for ${s.userName})` : '')],
        ['Model', `${s.model} · effort ${s.effort}`],
        ['Claude', s.llmConfigured ? 'configured' : 'not configured — run “ant auth login” or set ANTHROPIC_API_KEY'],
        ['Server-side model fallback', s.fallbacks ? 'on (if the primary model declines, a fallback model can answer)' : 'off'],
        ['Web search', s.webSearch ? 'on' : 'off'],
        ['Offline quick commands', s.quickCommands],
        ['Conversation memory', `forgets context after ${s.sessionIdleMinutes} idle minutes (long-term memories are kept)`],
        ['Confirmation timeout', `${s.confirmTimeoutSeconds} s`],
        ['Home Assistant', s.homeAssistant ? 'connected' : 'not configured'],
        ['Phone push (ntfy)', s.phonePush ? 'on' : 'off'],
        ['Version', s.version],
      ]
    : [];

  return (
    <Page title="Settings" subtitle="Configuration lives in the .env file in the project folder; restart JARVIS after changing it.">
      <ErrorNote error={settings.error} />
      <section className="panel divide-y divide-white/5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 px-5 py-3 sm:flex-row sm:justify-between">
            <span className="text-sm text-slate-400">{k}</span>
            <span className="text-sm text-slate-200 sm:text-right">{v}</span>
          </div>
        ))}
      </section>

      <section className="panel space-y-4 p-5">
        <h2 className="font-medium text-white">Access key</h2>
        <div className="flex gap-2">
          <input className="input font-mono" readOnly type={showKey ? 'text' : 'password'} value={key} />
          <button className="btn-ghost" onClick={() => setShowKey((v) => !v)} title={showKey ? 'Hide' : 'Show'}>
            {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <button className="btn-ghost" onClick={() => copy('key', key)} title="Copy">
            <Copy size={16} /> {copied === 'key' ? 'Copied' : ''}
          </button>
        </div>
        <button className="btn-danger" onClick={() => setApiKey('')}>
          <LogOut size={16} /> Forget key on this browser
        </button>
      </section>

      <section className="panel space-y-4 p-5">
        <h2 className="font-medium text-white">Talk to JARVIS from your iPhone (Siri)</h2>
        <div className="flex flex-col gap-6 md:flex-row">
          <div className="shrink-0 self-start rounded-xl bg-white p-3">
            <QRCodeSVG value={endpoint} size={132} />
          </div>
          <ol className="list-inside list-decimal space-y-2 text-sm leading-relaxed text-slate-300">
            <li>
              In the Shortcuts app, create a shortcut named <b>“Jarvis”</b> (so “Hey Siri, Jarvis” runs it).
            </li>
            <li>
              Add <b>Dictate Text</b>.
            </li>
            <li>
              Add <b>Get Contents of URL</b> → <span className="font-mono text-sky-300">{endpoint}</span>
              <button className="ml-2 text-xs text-sky-400 hover:underline" onClick={() => copy('url', endpoint)}>
                {copied === 'url' ? 'copied' : 'copy'}
              </button>
              <br />
              Method <b>POST</b>; header <span className="font-mono">Authorization</span> = <span className="font-mono">Bearer &lt;access key&gt;</span>; Request Body <b>JSON</b>:{' '}
              <span className="font-mono">command</span> = Dictated Text, <span className="font-mono">source</span> = siri, <span className="font-mono">sessionId</span> = siri.
            </li>
            <li>
              Add <b>Get Dictionary Value</b> “reply”, then <b>Speak Text</b>.
            </li>
            <li>
              For approvals: add <b>If</b> “status” is <span className="font-mono">awaiting_confirmation</span> → <b>Dictate Text</b> → the same <b>Get Contents of URL</b> → speak its “reply”.
            </li>
          </ol>
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          The QR code holds the address your browser is using now. For use away from home, install Tailscale on the laptop and the iPhone and use the laptop's Tailscale address
          instead. Never expose this port to the open internet.
        </p>
      </section>
    </Page>
  );
}
