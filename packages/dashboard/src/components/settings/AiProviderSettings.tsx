import React, { useState } from 'react';
import { BrainCircuit, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';

interface AiProviderSettingsProps {
  settings: {
    provider: string;
    apiKey: string;
    model: string;
  };
  onSave: (settings: any) => Promise<boolean>;
}

export function AiProviderSettings({ settings, onSave }: AiProviderSettingsProps) {
  const [formData, setFormData] = useState(settings);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);

  const providers = [
    { id: 'gemini', name: 'Google Gemini' },
    { id: 'openai', name: 'OpenAI' },
    { id: 'ollama', name: 'Ollama (Local)' },
  ];

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const success = await onSave(formData);
      setTestResult(success ? 'success' : 'error');
    } catch (e) {
      setTestResult('error');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <GlassCard title="AI Provider" icon={BrainCircuit} subtitle="Configure the brain behind SIRI Command.">
      <div className="space-y-4 mt-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Provider</label>
          <select
            value={formData.provider}
            onChange={(e) => setFormData({ ...formData, provider: e.target.value })}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
          >
            {providers.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        {formData.provider !== 'ollama' && (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">API Key</label>
            <input
              type="password"
              value={formData.apiKey}
              onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
              placeholder={`Enter your ${providers.find(p => p.id === formData.provider)?.name} API Key`}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
            />
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Model Name</label>
          <input
            type="text"
            value={formData.model}
            onChange={(e) => setFormData({ ...formData, model: e.target.value })}
            placeholder="e.g. gemini-1.5-pro, gpt-4o"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
          />
        </div>

        <div className="pt-4 flex items-center justify-between border-t border-slate-100">
          <div className="flex items-center gap-2">
            {testResult === 'success' && <span className="flex items-center gap-1.5 text-sm text-emerald-600 font-medium"><CheckCircle2 className="w-4 h-4" /> Connection successful</span>}
            {testResult === 'error' && <span className="flex items-center gap-1.5 text-sm text-rose-600 font-medium"><AlertCircle className="w-4 h-4" /> Connection failed</span>}
          </div>
          <button
            onClick={handleTest}
            disabled={isTesting}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
          >
            {isTesting && <Loader2 className="w-4 h-4 animate-spin" />}
            Save & Test Connection
          </button>
        </div>
      </div>
    </GlassCard>
  );
}
