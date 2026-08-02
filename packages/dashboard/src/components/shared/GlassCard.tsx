import React from 'react';
import { clsx } from 'clsx';
import { LucideIcon } from 'lucide-react';

interface GlassCardProps {
  title?: string;
  subtitle?: string;
  icon?: LucideIcon;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
}

export function GlassCard({ title, subtitle, icon: Icon, className, children, onClick }: GlassCardProps) {
  return (
    <div 
      onClick={onClick}
      className={clsx(
        'relative bg-white/70 backdrop-blur-xl border border-white/20 shadow-lg rounded-2xl overflow-hidden',
        onClick && 'cursor-pointer hover:scale-[1.01] hover:shadow-xl transition-all duration-300',
        className
      )}
    >
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-purple-500 opacity-50" />
      <div className="p-6">
        {(title || Icon) && (
          <div className="flex items-center gap-3 mb-4">
            {Icon && <Icon className="w-6 h-6 text-blue-600" />}
            <div>
              {title && <h3 className="text-lg font-semibold text-slate-800">{title}</h3>}
              {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
