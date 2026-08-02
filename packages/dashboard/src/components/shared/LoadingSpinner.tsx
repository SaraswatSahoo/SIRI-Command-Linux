import React from 'react';
import { clsx } from 'clsx';

interface LoadingSpinnerProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function LoadingSpinner({ className, size = 'md' }: LoadingSpinnerProps) {
  const sizes = {
    sm: 'w-4 h-4 border-2',
    md: 'w-8 h-8 border-3',
    lg: 'w-12 h-12 border-4',
  };

  return (
    <div className={clsx('flex justify-center items-center', className)}>
      <div 
        className={clsx(
          'rounded-full animate-spin border-slate-200 border-t-blue-600',
          sizes[size]
        )} 
      />
    </div>
  );
}
