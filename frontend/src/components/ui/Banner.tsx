import React from 'react';

type BannerTone = 'caution' | 'error' | 'success';

interface BannerProps {
  tone: BannerTone;
  title?: string;
  children: React.ReactNode;
}

const toneClasses: Record<BannerTone, string> = {
  caution: 'bg-caution-bg border-[#E3C381] text-caution-text',
  error: 'bg-[#FDF2F2] border-[#E8A5A5] text-rejected',
  success: 'bg-[#E9F7EE] border-[#A7DCBA] text-[#14652B]',
};

export const Banner: React.FC<BannerProps> = ({ tone, title, children }) => {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-surface border px-4 py-3 text-[14px] ${toneClasses[tone]}`}
    >
      {title && <p className="font-bold mb-0.5">{title}</p>}
      <div>{children}</div>
    </div>
  );
};
