import React, { useState } from 'react';
import { Send, Mic, Command } from 'lucide-react';
import { clsx } from 'clsx';

interface CommandInputProps {
  onSend: (command: string) => void;
  isExecuting?: boolean;
}

export function CommandInput({ onSend, isExecuting = false }: CommandInputProps) {
  const [value, setValue] = useState('');

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (value.trim() && !isExecuting) {
      onSend(value.trim());
      setValue('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="relative group">
      <div className="absolute -inset-0.5 bg-gradient-to-r from-blue-500 to-purple-500 rounded-2xl blur opacity-30 group-hover:opacity-60 transition duration-500" />
      <form 
        onSubmit={handleSubmit}
        className="relative bg-white/80 backdrop-blur-xl rounded-2xl flex items-center p-2 shadow-sm"
      >
        <div className="p-3 text-slate-400">
          <Command className="w-6 h-6" />
        </div>
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isExecuting}
          placeholder="Ask Siri Command to do something..."
          className="flex-1 bg-transparent border-none outline-none text-slate-800 placeholder-slate-400 text-lg py-3 px-2 disabled:opacity-50"
          autoFocus
        />
        <div className="flex items-center gap-2 pr-2">
          <div className="hidden sm:flex items-center gap-1 px-2 py-1 bg-slate-100 rounded text-xs text-slate-500 font-medium">
            <span>Press</span>
            <kbd className="font-mono bg-white px-1.5 py-0.5 rounded border shadow-sm">↵</kbd>
          </div>
          <button
            type="button"
            className="p-3 text-slate-400 hover:text-blue-500 hover:bg-blue-50 rounded-xl transition-colors"
          >
            <Mic className="w-5 h-5" />
          </button>
          <button
            type="submit"
            disabled={!value.trim() || isExecuting}
            className={clsx(
              "p-3 rounded-xl flex items-center justify-center transition-all duration-300",
              value.trim() && !isExecuting 
                ? "bg-blue-600 text-white shadow-md hover:bg-blue-700 hover:shadow-lg" 
                : "bg-slate-100 text-slate-400 cursor-not-allowed"
            )}
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </form>
    </div>
  );
}
