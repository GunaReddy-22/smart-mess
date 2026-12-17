import React from 'react';
import { Chip } from './Chip';
import { IconCheck, IconClock, IconX } from './Icons';

interface MealRowProps {
  mealName: string;
  timeRange: string;
  status: 'eaten' | 'open' | 'upcoming' | 'paused';
  statusLabel: string;
}

/**
 * Student Home meal row with status icon, time range, and exact right-aligned state (UI Spec Pages 14-15 & 23).
 */
export const MealRow: React.FC<MealRowProps> = ({ mealName, timeRange, status, statusLabel }) => {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="flex items-center gap-3 min-w-0">
        {status === 'eaten' && (
          <span className="h-7 w-7 shrink-0 rounded-full bg-entry-ok text-white flex items-center justify-center">
            <IconCheck size={14} />
          </span>
        )}
        {status === 'open' && (
          <span className="h-7 w-7 shrink-0 rounded-full border-2 border-mess-a flex items-center justify-center">
            <span className="h-2.5 w-2.5 rounded-full bg-mess-a" />
          </span>
        )}
        {status === 'upcoming' && (
          <span className="h-7 w-7 shrink-0 rounded-full border border-[#C7D0DB] text-ink-soft flex items-center justify-center">
            <IconClock size={14} />
          </span>
        )}
        {status === 'paused' && (
          <span className="h-7 w-7 shrink-0 rounded-full bg-[#E8ECEF] text-ink-soft flex items-center justify-center">
            <IconX size={14} />
          </span>
        )}

        <div className="min-w-0">
          <p className="font-bold text-[0.9375rem] text-ink leading-snug">{mealName}</p>
          <p className="text-[0.8125rem] text-ink-soft tabular-nums">{timeRange}</p>
        </div>
      </div>

      <div className="shrink-0">
        {status === 'open' ? (
          <Chip tone="mess-a">{statusLabel}</Chip>
        ) : status === 'paused' ? (
          <Chip tone="paused">{statusLabel}</Chip>
        ) : (
          <span className="text-[0.8125rem] font-bold text-ink-soft tabular-nums">{statusLabel}</span>
        )}
      </div>
    </div>
  );
};
