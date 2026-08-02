import React, { useState } from 'react';
import { Send, Mic, Command, Loader2, Play, Trash2, Sparkles, Monitor, Music, Volume2, Lock, Terminal as TerminalIcon } from 'lucide-react';
import { api } from '../services/api';
import { useMutation } from '@tanstack/react-query';

export default function CommandCenterPage() {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [output, setOutput] = useState<{ type: 'system' | 'user' | 'error'; text: string }[]>([
    { type: 'system', text: 'SIRI Command AI Core Ready. Enter a natural language voice or text command.' },
  ]);

  const quickCommands = [
    { label: 'Open YouTube', cmd: 'Open YouTube', icon: Play },
    { label: 'Play Music', cmd: 'Play lo-fi music', icon: Music },
    { label: 'Increase Volume', cmd: 'Increase laptop volume', icon: Volume2 },
    { label: 'Open Terminal', cmd: 'Open terminal', icon: TerminalIcon },
    { label: 'Lock Screen', cmd: 'Lock my laptop', icon: Lock },
    { label: 'Git Pull Repo', cmd: 'Pull my latest GitHub repository', icon: Monitor },
  ];

  const sendMutation = useMutation({
    mutationFn: (cmd: string) => api.sendCommand(cmd),
    onSuccess: (data) => {
      setOutput((prev) => [
        ...prev,
        {
          type: 'system',
          text: `Intent Matched: ${data?.intent?.intent || 'Executed'} (Confidence: ${
            data?.intent?.confidence ? Math.round(data.intent.confidence * 100) : 100
          }%)`,
        },
        { type: 'system', text: data?.voiceResponse || data?.response || 'Command executed successfully.' },
      ]);
    },
    onError: (err: any) => {
      setOutput((prev) => [...prev, { type: 'error', text: `Execution Failed: ${err.message || 'Server error'}` }]);
    },
  });

  const handleSend = (commandText: string) => {
    if (!commandText.trim() || sendMutation.isPending) return;
    setOutput((prev) => [...prev, { type: 'user', text: commandText }]);
    sendMutation.mutate(commandText);
    setInput('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSend(input);
  };

  const toggleMic = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Speech recognition is not supported in this browser. Please use Google Chrome.');
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;

    if (!isListening) {
      setIsListening(true);
      recognition.start();
      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInput(transcript);
        setIsListening(false);
        handleSend(transcript);
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
    } else {
      setIsListening(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-4 max-w-5xl mx-auto pb-4">
      {/* Quick Action Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider whitespace-nowrap flex items-center gap-1">
          <Sparkles size={13} className="text-amber-500" /> Quick Actions:
        </span>
        {quickCommands.map((item, idx) => (
          <button
            key={idx}
            onClick={() => handleSend(item.cmd)}
            disabled={sendMutation.isPending}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200/80 hover:border-blue-300 hover:bg-blue-50/50 rounded-xl text-xs font-medium text-gray-700 shadow-sm transition-all whitespace-nowrap disabled:opacity-50"
          >
            <item.icon size={13} className="text-blue-500" />
            {item.label}
          </button>
        ))}
      </div>

      {/* Terminal Output Area */}
      <div className="flex-1 glass-card rounded-2xl p-4 overflow-hidden flex flex-col shadow-sm border border-gray-200/80">
        <div className="flex items-center justify-between px-2 pb-2 mb-2 border-b border-gray-800/40">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-rose-500"></span>
            <span className="w-3 h-3 rounded-full bg-amber-500"></span>
            <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
            <span className="text-xs font-mono text-gray-400 ml-2">siri-command-session</span>
          </div>
          <button
            onClick={() =>
              setOutput([{ type: 'system', text: 'SIRI Command AI Core Ready. Enter a natural language voice or text command.' }])
            }
            className="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1 p-1 rounded hover:bg-gray-800 transition-colors"
          >
            <Trash2 size={13} /> Clear Log
          </button>
        </div>

        <div className="flex-1 overflow-y-auto font-mono text-sm space-y-2 p-4 bg-gray-950 text-gray-300 rounded-xl border border-gray-800">
          {output.map((msg, i) => (
            <div
              key={i}
              className={
                msg.type === 'user'
                  ? 'text-blue-400 flex items-start gap-2'
                  : msg.type === 'error'
                  ? 'text-rose-400 flex items-start gap-2'
                  : 'text-emerald-400 flex items-start gap-2'
              }
            >
              <span className="opacity-50 select-none">{msg.type === 'user' ? '>' : msg.type === 'error' ? '!' : '$'}</span>
              <span>{msg.text}</span>
            </div>
          ))}
          {sendMutation.isPending && (
            <div className="text-amber-400/80 animate-pulse flex items-center gap-2">
              <span className="opacity-50 select-none">$</span>
              <span>Executing AI Intent...</span>
            </div>
          )}
        </div>
      </div>

      {/* Input Box */}
      <div className="glass-card rounded-2xl p-2 flex items-center gap-2 shadow-md bg-white/90 border border-gray-200">
        <button
          onClick={toggleMic}
          type="button"
          className={`p-3 rounded-xl transition-all ${
            isListening
              ? 'bg-rose-500 text-white animate-bounce'
              : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50'
          }`}
          title={isListening ? 'Listening...' : 'Click to Speak (Voice Command)'}
        >
          <Mic size={20} />
        </button>

        <form onSubmit={handleSubmit} className="flex-1 flex items-center">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sendMutation.isPending}
            placeholder={isListening ? 'Listening to voice...' : 'Type "Open YouTube", "Play music", "Git pull"...'}
            className="w-full bg-transparent border-none focus:outline-none focus:ring-0 text-base py-3 px-2 placeholder-gray-400"
            autoFocus
          />
          <div className="flex items-center gap-2 pr-2">
            <span className="hidden md:flex items-center gap-1 text-xs text-gray-400 border border-gray-200 rounded px-2 py-1">
              <Command size={12} /> Enter
            </span>
            <button
              type="submit"
              disabled={!input.trim() || sendMutation.isPending}
              className="p-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-all shadow-sm"
            >
              {sendMutation.isPending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
