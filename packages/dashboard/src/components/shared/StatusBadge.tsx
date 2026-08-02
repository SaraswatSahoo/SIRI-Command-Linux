import React from 'react';
import { clsx } from 'clsx';

interface StatusBadgeProps {
  status: 'success' | 'error' | 'warning' | 'info' | 'pending' | 'processing';
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const styles = {
    success: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    error: 'bg-rose-100 text-rose-800 border-rose-200',
    warning: 'bg-amber-100 text-amber-800 border-amber-200',
    info: 'bg-blue-100 text-blue-800 border-blue-200',
    pending: 'bg-slate-100 text-slate-800 border-slate-200',
    processing: 'bg-purple-100 text-purple-800 border-purple-200',
  };

  const dots = {
    success: 'bg-emerald-500',
    error: 'bg-rose-500',
    warning: 'bg-amber-500',
    info: 'bg-blue-500',
    pending: 'bg-slate-500',
    processing: 'bg-purple-500 animate-pulse',
  };

  return (
    <span className={clsx(
      'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border shadow-sm',
      styles[status],
      className
    )}>
      <span className={clsx('w-1.5 h-1.5 rounded-full', dots[status])} />
      <span className="capitalize">{status}</span>
    </span>
  );
}
