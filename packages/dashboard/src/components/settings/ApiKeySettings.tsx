import React, { useState } from 'react';
import { Key, Eye, EyeOff, Copy, RefreshCw, CheckCircle2 } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';

interface ApiKeySettingsProps {
  apiKey: string;
  onRegenerate: () => void;
}

export function ApiKeySettings({ apiKey, onRegenerate }: ApiKeySettingsProps) {
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(apiKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <GlassCard title="API Key Configuration" icon={Key} subtitle="Used to authenticate external clients (like Shortcuts) with this server.">
      <div className="mt-4 p-1 bg-slate-50 border border-slate-200 rounded-xl flex items-center">
        <div className="flex-1 px-4 font-mono text-sm text-slate-700 overflow-hidden text-ellipsis whitespace-nowrap">
          {showKey ? apiKey : '•'.repeat(apiKey.length || 32)}
        </div>
        <div className="flex items-center gap-1 p-1">
          <button
            onClick={() => setShowKey(!showKey)}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-white rounded-lg transition-colors"
            title={showKey ? "Hide key" : "Show key"}
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <button
            onClick={handleCopy}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-white rounded-lg transition-colors"
            title="Copy to clipboard"
          >
            {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <button
          onClick={onRegenerate}
          className="flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          Regenerate Key
        </button>
      </div>
    </GlassCard>
  );
}
