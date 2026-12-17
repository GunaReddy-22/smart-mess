import React from 'react';

type ChipTone = 'mess-a' | 'mess-b' | 'active' | 'rebate' | 'suspended' | 'paused';

interface ChipProps {
  tone: ChipTone;
  children: React.ReactNode;
}

const toneClasses: Record<ChipTone, string> = {
  'mess-a': 'bg-[#E3F4F4] text-[#095C5B]',
  'mess-b': 'bg-[#F5E6F1] text-[#632251]',
  active: 'bg-[#E4F5E9] text-[#14652B]',
  rebate: 'bg-caution-bg text-caution-text',
  suspended: 'bg-[#FCE7E7] text-rejected',
  paused: 'bg-[#E8ECEF] text-ink-soft',
};

export const Chip: React.FC<ChipProps> = ({ tone, children }) => {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-bold whitespace-nowrap',
        toneClasses[tone],
      ].join(' ')}
    >
      {tone === 'active' && <span className="h-2 w-2 rounded-full bg-entry-ok" aria-hidden="true" />}
      {children}
    </span>
  );
};
