import React, { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import html2canvas from 'html2canvas';
import { StudentProfile } from '../../types/api';
import { Button } from '../../components/ui/Button';
import { IconArrowLeft, IconDownload } from '../../components/ui/Icons';

interface MessPassCardProps {
  student: StudentProfile;
  onBack: () => void;
}

/**
 * High-contrast Mess Pass card with Level-H error correction QR and wide white quiet zone (UI Spec Page 15).
 * Encodes ONLY the opaque server-generated `qrToken` UUID — never student details or mess name.
 */
export const MessPassCard: React.FC<MessPassCardProps> = ({ student, onBack }) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [downloading, setDownloading] = useState(false);

  const isMessA = student.allottedMess === 'MESS_A';
  const messLabel = isMessA ? 'Mess A' : 'Mess B';

  const handleDownloadPng = async () => {
    if (!cardRef.current) return;
    setDownloading(true);
    try {
      const canvas = await html2canvas(cardRef.current, {
        scale: 3, // High-DPI export so QR scans cleanly on cracked or dim screens
        backgroundColor: '#FFFFFF',
      });
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = url;
      link.download = `MessPass_${student.rollNumber}.png`;
      link.click();
      // Record the saved token locally so the Student Home screen can alert if OCW later rotates the QR
      try {
        localStorage.setItem(`messpass_saved_qr_${student.rollNumber}`, student.qrToken);
      } catch {
        // Storage unavailable in private mode; ignore silently
      }
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[0.875rem] font-bold text-ink hover:underline min-h-[40px]"
        >
          <IconArrowLeft size={16} />
          <span>Home</span>
        </button>
        <span
          className={[
            'rounded-full px-3 py-1 text-[0.8125rem] font-bold',
            isMessA ? 'bg-[#E3F4F4] text-[#095C5B]' : 'bg-[#F5E6F1] text-[#632251]',
          ].join(' ')}
        >
          {messLabel}
        </span>
      </div>

      {/* Downloadable High-Contrast Pass Card (14px radius, flat 2px border for photo gallery) */}
      <div
        ref={cardRef}
        className="rounded-pass overflow-hidden border-2 border-ink bg-white"
      >
        <div
          className={[
            'px-5 py-4 text-white flex items-center justify-between',
            isMessA ? 'bg-mess-a' : 'bg-mess-b',
          ].join(' ')}
        >
          <span className="font-signage text-[1.625rem] leading-none">{messLabel}</span>
          <div className="text-right text-[0.75rem] leading-tight opacity-95">
            <p className="font-bold">Mess pass</p>
            <p>Active semester</p>
          </div>
        </div>

        {/* Wide white quiet zone around Level-H QR code */}
        <div className="bg-white px-4 sm:px-8 pt-6 sm:pt-8 pb-6 flex flex-col items-center">
          <div className="bg-white p-2 sm:p-4 max-w-full flex justify-center">
            <QRCodeCanvas
              value={student.qrToken}
              size={220}
              level="H"
              includeMargin={true}
              bgColor="#FFFFFF"
              fgColor="#000000"
              style={{ maxWidth: '100%', height: 'auto' }}
            />
          </div>

          <p className="mt-4 font-bold text-[1.25rem] text-ink text-center">{student.name}</p>
          <p className="mt-1 text-[0.9375rem] text-ink-soft tabular-nums">{student.rollNumber}</p>
        </div>

        <div className="border-t border-dashed border-[#CBD5E1] px-5 py-3 text-center text-[0.75rem] text-ink-soft">
          One entry per meal. Anyone else using this pass blocks your meal.
        </div>
      </div>

      <div className="space-y-2">
        <Button fullWidth onClick={handleDownloadPng} disabled={downloading}>
          <span className="inline-flex items-center justify-center gap-2">
            <IconDownload size={16} />
            <span>{downloading ? 'Saving PNG...' : 'Save pass as image'}</span>
          </span>
        </Button>
        <p className="text-center text-[0.8125rem] text-ink-soft">Turn screen brightness up at the counter.</p>
      </div>
    </div>
  );
};
