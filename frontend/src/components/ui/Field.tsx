import React from 'react';

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helperText?: string;
  error?: string;
  tabular?: boolean;
}

export const Field: React.FC<FieldProps> = ({
  id,
  label,
  helperText,
  error,
  tabular = false,
  className = '',
  ...rest
}) => {
  const inputId = id ?? `field-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-[0.875rem] font-bold text-ink">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        className={[
          'min-h-[48px] lg:min-h-[40px] w-full rounded-control border bg-white px-4 text-[1rem] lg:text-[0.9375rem] text-ink placeholder:text-[#7E8C9E]',
          error ? 'border-rejected ring-1 ring-rejected' : 'border-[#B8C2CE]',
          tabular ? 'tabular-nums' : '',
          className,
        ].join(' ')}
        {...rest}
      />
      {error ? (
        <p role="alert" className="text-[0.8125rem] font-bold text-rejected">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-[0.8125rem] text-ink-soft">{helperText}</p>
      ) : null}
    </div>
  );
};
