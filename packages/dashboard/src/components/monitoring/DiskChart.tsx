import React from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { GlassCard } from '../shared/GlassCard';

interface DiskChartProps {
  disks: { name: string; used: number; total: number }[];
}

export function DiskChart({ disks = [] }: DiskChartProps) {
  const COLORS = ['#f59e0b', '#fef3c7'];

  return (
    <GlassCard title="Disk Usage">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
        {disks.length === 0 ? (
          <div className="col-span-2 text-center text-sm text-slate-500 py-8">No disk data available</div>
        ) : (
          disks.map((disk, i) => {
            const usedPercent = Math.round((disk.used / disk.total) * 100);
            const data = [
              { name: 'Used', value: disk.used },
              { name: 'Free', value: disk.total - disk.used }
            ];
            
            return (
              <div key={i} className="flex flex-col items-center p-4 bg-slate-50 rounded-xl">
                <div className="w-full h-32 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data}
                        cx="50%"
                        cy="50%"
                        innerRadius={30}
                        outerRadius={50}
                        startAngle={90}
                        endAngle={-270}
                        dataKey="value"
                        stroke="none"
                      >
                        {data.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-sm font-bold text-slate-700">{usedPercent}%</span>
                  </div>
                </div>
                <h4 className="text-sm font-medium text-slate-700 mt-2">{disk.name}</h4>
                <p className="text-xs text-slate-500">
                  {disk.used}GB / {disk.total}GB
                </p>
              </div>
            );
          })
        )}
      </div>
    </GlassCard>
  );
}
