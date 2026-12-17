import React from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  helperText?: string;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  helperText,
}: SegmentedControlProps<T>) {
  return (
    <div className="space-y-2">
      <span className="block text-[0.875rem] font-bold text-ink">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="grid rounded-control border border-[#B8C2CE] bg-white overflow-hidden divide-x divide-[#B8C2CE]"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={[
                'min-h-[40px] px-1.5 sm:px-3 text-[0.75rem] sm:text-[0.875rem] font-bold transition-colors truncate',
                active ? 'bg-ink text-white' : 'bg-white text-ink hover:bg-[#F7F9FB]',
                disabled ? 'opacity-60 cursor-not-allowed' : '',
              ].join(' ')}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {helperText && <p className="text-[0.8125rem] text-ink-soft">{helperText}</p>}
    </div>
  );
}
