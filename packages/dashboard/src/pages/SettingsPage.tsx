import React, { useState } from 'react';
import { Bot, QrCode, Copy, Check, Download, Info, ShieldCheck, Loader2, Sparkles, Smartphone, Network, ShieldAlert } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { QRCodeCanvas } from 'qrcode.react';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState('gemini');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [selectedIp, setSelectedIp] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const { data: settings, isLoading } = useQuery<any>({
    queryKey: ['settings'],
    queryFn: api.getSettings,
  });

  const saveMutation = useMutation({
    mutationFn: (data: any) => api.updateSettings(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
  });

  // Calculate active host IP for iPhone Siri Shortcut
  const lanIp = settings?.lanIp || (typeof window !== 'undefined' ? window.location.hostname : 'localhost');
  const tailscaleIp = settings?.tailscaleIp || null;
  const allIps: string[] = settings?.allIps || [lanIp];
  const activeIp = selectedIp || tailscaleIp || lanIp;
  const apiEndpoint = `http://${activeIp}:3000/api/command`;

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(apiEndpoint);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const samplePayload = JSON.stringify({ command: "Hey Siri, open YouTube and play lofi music" }, null, 2);

  const handleCopyPayload = () => {
    navigator.clipboard.writeText(samplePayload);
    setCopiedPayload(true);
    setTimeout(() => setCopiedPayload(false), 2000);
  };

  const handleDownloadShortcutConfig = () => {
    const config = {
      name: "SIRI Command Desktop Automation",
      endpoint: apiEndpoint,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "your-secure-api-key-here"
      },
      sampleBody: {
        command: "Shortcut Input"
      },
      instructions: [
        "1. Open Apple Shortcuts on your iPhone.",
        "2. Create a new Shortcut called 'Desktop Command' or 'Siri Command'.",
        "3. Add Action: 'Dictate Text'.",
        "4. Add Action: 'Get Contents of URL'.",
        "5. Set Method to POST, URL to " + apiEndpoint + ", Headers to x-api-key: your-secure-api-key-here.",
        "6. Set Request Body to JSON: {\"command\": Dictated Text}.",
        "7. Add Action: 'Speak Text' for the JSON response key 'voiceResponse'."
      ]
    };
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'siri-command-ios-setup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-12">
      <div>
        <h2 className="text-2xl font-bold text-gray-800">System Settings & Integration</h2>
        <p className="text-sm text-gray-500 mt-1">Configure AI providers, Tailscale remote access, and Apple Siri Shortcuts setup.</p>
      </div>

      {/* AI Provider Section */}
      <div className="glass-card rounded-2xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
              <Bot size={22} />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-gray-900">AI Provider Configuration</h3>
              <p className="text-xs text-gray-500">Choose which AI LLM engine parses your voice intents</p>
            </div>
          </div>
          {saveSuccess && (
            <span className="text-xs font-medium bg-emerald-50 text-emerald-600 px-3 py-1 rounded-full flex items-center gap-1">
              <Check size={14} /> Saved!
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="flex justify-center p-6"><Loader2 className="animate-spin text-blue-500" /></div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">AI Provider</label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="gemini">Google Gemini (Recommended)</option>
                  <option value="openai">OpenAI (GPT-4o / Mini)</option>
                  <option value="ollama">Ollama (Local LLM)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Model Name</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="gemini-2.5-flash"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => saveMutation.mutate({ aiProvider: provider, aiModel: model })}
                disabled={saveMutation.isPending}
                className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-all shadow-sm flex items-center gap-2 disabled:opacity-50"
              >
                {saveMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                Save AI Settings
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Apple Shortcuts & Siri Integration Section */}
      <div className="glass-card rounded-2xl p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2.5 bg-purple-50 text-purple-600 rounded-xl">
            <Smartphone size={22} />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Apple Siri & Shortcuts Integration</h3>
            <p className="text-xs text-gray-500">Scan QR Code or copy endpoint to connect your iPhone directly to this computer</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
          {/* QR Code Column */}
          <div className="flex flex-col items-center justify-center p-6 bg-gray-50 rounded-2xl border border-gray-200/80 text-center">
            <div className="p-3 bg-white rounded-xl shadow-sm border border-gray-100 mb-3">
              <QRCodeCanvas value={apiEndpoint} size={180} level="H" includeMargin={true} />
            </div>
            <p className="text-xs font-semibold text-gray-700 mb-1">Scan with iPhone Camera</p>
            <p className="text-[11px] text-gray-500">Encodes <code className="bg-gray-200 px-1 py-0.5 rounded">{activeIp}</code> for Siri Shortcut pairing</p>
          </div>

          {/* Setup Guide Column */}
          <div className="md:col-span-2 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider">Target IP Address / Network Interface</label>
                {tailscaleIp ? (
                  <span className="text-[11px] text-emerald-600 flex items-center gap-1 font-medium bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    <ShieldCheck size={13} /> Tailscale Active ({tailscaleIp})
                  </span>
                ) : (
                  <span className="text-[11px] text-gray-500 flex items-center gap-1 font-medium">
                    <Network size={12} /> {allIps.length} IPs Detected
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                <select
                  value={activeIp}
                  onChange={(e) => setSelectedIp(e.target.value)}
                  className="p-2 bg-white border border-gray-200 rounded-xl text-xs font-mono font-medium focus:ring-2 focus:ring-purple-500"
                >
                  {tailscaleIp && (
                    <option value={tailscaleIp}>Tailscale IP: {tailscaleIp} (Remote Anywhere)</option>
                  )}
                  <option value={lanIp}>Local Wi-Fi IP: {lanIp} (Home Network)</option>
                  {allIps.filter(ip => ip !== lanIp && ip !== tailscaleIp).map(ip => (
                    <option key={ip} value={ip}>Network IP: {ip}</option>
                  ))}
                  <option value="localhost">Localhost (127.0.0.1 - Computer Only)</option>
                </select>
                <div className="text-[11px] text-gray-500 flex items-center">
                  {tailscaleIp ? (
                    <span>🔒 <strong>Tailscale Enabled:</strong> Your iPhone can control this laptop from anywhere over cellular.</span>
                  ) : (
                    <span>💡 Select <strong>Local Wi-Fi IP ({lanIp})</strong> or enable Tailscale for remote cellular access.</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={apiEndpoint}
                  className="flex-1 p-2.5 font-mono text-xs bg-gray-100 border border-gray-200 rounded-xl text-gray-800"
                />
                <button
                  onClick={handleCopyUrl}
                  className="px-3 py-2.5 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5"
                >
                  {copiedUrl ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  {copiedUrl ? 'Copied!' : 'Copy Endpoint'}
                </button>
              </div>
            </div>

            <div className="bg-purple-50/60 border border-purple-100 rounded-xl p-4 text-xs space-y-2 text-purple-900">
              <p className="font-semibold flex items-center gap-1.5 text-purple-900">
                <Info size={15} className="text-purple-600" /> How to create your Siri Voice Shortcut on iPhone:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-purple-800 text-[12px] leading-relaxed pl-1">
                <li>Make sure your iPhone is connected to Wi-Fi or active on <strong>Tailscale</strong>.</li>
                <li>Open <strong>Shortcuts</strong> app on iPhone → Tap <strong>+</strong> to add a new shortcut.</li>
                <li>Name it <strong>"Hey Siri, Desktop"</strong> or <strong>"Laptop Command"</strong>.</li>
                <li>Add Action: <strong>Dictate Text</strong> (Voice input).</li>
                <li>Add Action: <strong>Get Contents of URL</strong> → POST to <code className="bg-purple-100 px-1 py-0.5 rounded font-mono">{apiEndpoint}</code>.</li>
                <li>Set Headers: <code className="bg-purple-100 px-1 py-0.5 rounded font-mono">x-api-key: your-secure-api-key-here</code>.</li>
                <li>Set Body JSON: <code className="bg-purple-100 px-1 py-0.5 rounded font-mono">{`{"command": Provided Input}`}</code>.</li>
                <li>Add Action: <strong>Speak Text</strong> → Select <code className="bg-purple-100 px-1 py-0.5 rounded font-mono">voiceResponse</code> from result.</li>
              </ol>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={handleDownloadShortcutConfig}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-medium transition-all shadow-sm flex items-center gap-1.5"
              >
                <Download size={14} /> Download iPhone Setup Config (.json)
              </button>
              <button
                onClick={handleCopyPayload}
                className="px-4 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5"
              >
                {copiedPayload ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                {copiedPayload ? 'Copied Payload!' : 'Copy Sample Siri Payload'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
