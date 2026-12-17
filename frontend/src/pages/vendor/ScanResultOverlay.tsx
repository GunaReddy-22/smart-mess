import React, { useEffect, useRef, useState } from 'react';
import { IconCheck, IconClock, IconPause, IconX } from '../../components/ui/Icons';

export interface ScanOverlayData {
  code:
    | 'ENTRY_GRANTED'
    | 'RECENTLY_SCANNED'
    | 'ALREADY_EATEN'
    | 'WRONG_MESS'
    | 'ACCOUNT_INACTIVE'
    | 'MEAL_WINDOW_CLOSED'
    | 'INVALID_QR';
  message: string;
  student?: {
    rollNumber: string;
    name: string;
    photoUrl?: string | null;
  };
  actualMess?: 'MESS_A' | 'MESS_B';
  headerLabel: string;
  count: number;
  offlineQueued?: boolean;
}

interface ScanResultOverlayProps {
  result: ScanOverlayData;
  onDone: () => void;
}

const DISPLAY_MS = 4000;

/**
 * Full-bleed 4-second auto-clearing scan result screen (UI Spec Pages 16-17 & 23).
 * Uses colour + SVG icon + word + sound + vibration. Shows countdown as both bar and text.
 */
export const ScanResultOverlay: React.FC<ScanResultOverlayProps> = ({ result, onDone }) => {
  const [remainingMs, setRemainingMs] = useState(DISPLAY_MS);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    setRemainingMs(DISPLAY_MS);
    const start = Date.now();
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const left = Math.max(0, DISPLAY_MS - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(interval);
        onDoneRef.current();
      }
    }, 50);

    return () => window.clearInterval(interval);
  }, [result]);

  const progress = (remainingMs / DISPLAY_MS) * 100;
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const config = getOverlayConfig(result);

  return (
    <div
      role="status"
      aria-live="assertive"
      onClick={onDone}
      className={`fixed inset-0 z-50 flex flex-col justify-between p-6 text-white select-none ${config.bgClass}`}
    >
      <div className="flex items-center justify-between text-[0.9375rem] font-bold">
        <span>{result.headerLabel}</span>
        <span className="tabular-nums text-[1.125rem]">{result.count}</span>
      </div>

      <div className="flex flex-col items-center text-center my-auto space-y-4">
        <div
          className={`h-20 w-20 rounded-full bg-white flex items-center justify-center ${config.iconColor}`}
          aria-hidden="true"
        >
          {config.icon}
        </div>

        <h1 className="font-signage text-[2.75rem] leading-none tracking-tight uppercase">
          {config.headline}
        </h1>

        {result.student && (
          <div className="flex flex-col items-center space-y-2 pt-1">
            {result.student.photoUrl ? (
              <img
                src={result.student.photoUrl}
                alt={result.student.name}
                className="h-24 w-24 rounded-surface object-cover border-2 border-white bg-white/20"
              />
            ) : (
              <div className="h-24 w-24 rounded-surface bg-white/15 border-2 border-white/60 flex items-center justify-center text-[2rem] font-signage">
                {result.student.name
                  .split(' ')
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join('')
                  .toUpperCase()}
              </div>
            )}
            <p className="text-[1.5rem] font-bold leading-tight">{result.student.name}</p>
            <p className="text-[1rem] opacity-90 tabular-nums">{result.student.rollNumber}</p>
          </div>
        )}

        <div className="rounded-control bg-white px-4 py-2 text-[0.9375rem] font-bold text-ink">
          {result.message}
        </div>

        {config.subtext && <p className="text-[0.875rem] opacity-95 max-w-[304px]">{config.subtext}</p>}

        {result.offlineQueued && (
          <p className="text-[0.8125rem] font-bold bg-black/25 px-3 py-1 rounded-full">
            Saved offline &middot; will sync when signal returns
          </p>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-center text-[0.8125rem] opacity-90 tabular-nums">
          Ready for the next student ({secondsLeft}s)
        </p>
        <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
          <div className="h-full bg-white" style={{ width: `${progress}%` }} />
        </div>
      </div>
    </div>
  );
};

function getOverlayConfig(result: ScanOverlayData): {
  bgClass: string;
  icon: React.ReactNode;
  iconColor: string;
  headline: string;
  subtext?: string;
} {
  switch (result.code) {
    case 'ENTRY_GRANTED':
      return {
        bgClass: 'bg-entry-ok',
        icon: <IconCheck size={40} />,
        iconColor: 'text-entry-ok',
        headline: 'ENTRY OK',
      };
    case 'RECENTLY_SCANNED':
      return {
        bgClass: 'bg-[#9A5B00]',
        icon: <IconPause size={36} />,
        iconColor: 'text-[#9A5B00]',
        headline: 'SCANNED',
        subtext: 'Duplicate camera read within 15 seconds. Let the next student step up.',
      };
    case 'WRONG_MESS': {
      const target = result.actualMess === 'MESS_A' ? 'Mess A' : 'Mess B';
      return {
        bgClass: 'bg-rejected',
        icon: <IconX size={40} />,
        iconColor: 'text-rejected',
        headline: 'WRONG MESS',
        subtext: `Send to the ${target} counter. Not admitted.`,
      };
    }
    case 'ALREADY_EATEN':
      return {
        bgClass: 'bg-rejected',
        icon: <IconX size={40} />,
        iconColor: 'text-rejected',
        headline: 'ALREADY EATEN',
        subtext: 'Not admitted. Ask for a manual check if disputed.',
      };
    case 'ACCOUNT_INACTIVE':
      return {
        bgClass: 'bg-rejected',
        icon: <IconX size={40} />,
        iconColor: 'text-rejected',
        headline: 'NOT ADMITTED',
        subtext: 'Student must contact the Office of the Chief Warden.',
      };
    case 'MEAL_WINDOW_CLOSED':
      return {
        bgClass: 'bg-ink',
        icon: <IconClock size={38} />,
        iconColor: 'text-ink',
        headline: 'WINDOW CLOSED',
        subtext: 'Scanning opens automatically when the meal window begins.',
      };
    case 'INVALID_QR':
    default:
      return {
        bgClass: 'bg-rejected',
        icon: <IconX size={40} />,
        iconColor: 'text-rejected',
        headline: 'INVALID PASS',
        subtext: 'Not a valid pass. Check physical ID and use Manual entry if needed.',
      };
  }
}
