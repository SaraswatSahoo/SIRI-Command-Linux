import React from 'react';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';

interface MetricSparklineProps {
  data: number[];
  color: string;
  height?: number;
}

export function MetricSparkline({ data, color, height = 40 }: MetricSparklineProps) {
  const chartData = data.map((value, i) => ({ value, index: i }));

  return (
    <div style={{ height, width: '100%' }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData}>
          <defs>
            <linearGradient id={`color-${color.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.3} />
              <stop offset="95%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            fillOpacity={1}
            fill={`url(#color-${color.replace('#', '')})`}
            strokeWidth={2}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
