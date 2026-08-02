import React, { useState } from 'react';
import { QrCode, Copy, CheckCircle2, Apple } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';

export function ShortcutGenerator() {
  const [copied, setCopied] = useState(false);
  const serverUrl = window.location.origin;

  const handleCopy = () => {
    navigator.clipboard.writeText(serverUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <GlassCard title="Apple Shortcuts Integration" icon={Apple} subtitle="Connect your iOS devices to Siri Command.">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
        <div>
          <h4 className="text-sm font-semibold text-slate-800 mb-3">Setup Instructions</h4>
          <ol className="space-y-3 text-sm text-slate-600 list-decimal list-inside">
            <li>Open the Shortcuts app on your iPhone/iPad</li>
            <li>Create a new shortcut named "Siri Command"</li>
            <li>Add a "Dictate Text" action</li>
            <li>Add a "Get contents of URL" action</li>
            <li>Set the URL to your server address below</li>
            <li>Change method to POST and add your API Key to headers (x-api-key)</li>
            <li>Add the dictated text to the JSON body as "command"</li>
          </ol>
          
          <div className="mt-6 p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
            <div className="font-mono text-sm text-slate-700 truncate mr-4">{serverUrl}</div>
            <button
              onClick={handleCopy}
              className="flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg transition-colors"
            >
              {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              Copy URL
            </button>
          </div>
        </div>
        
        <div className="flex flex-col items-center justify-center p-6 bg-slate-50 border border-slate-200 rounded-2xl border-dashed">
          <QrCode className="w-32 h-32 text-slate-300 mb-4" />
          <p className="text-sm text-slate-500 text-center max-w-xs">
            Scan this QR code with your iPhone camera to automatically install the ready-made shortcut (Coming soon).
          </p>
        </div>
      </div>
    </GlassCard>
  );
}
