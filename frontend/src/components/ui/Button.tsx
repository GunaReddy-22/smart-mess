import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger-outline';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  fullWidth?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-ink text-white hover:bg-[#243652] disabled:bg-[#9BA5B2] disabled:text-white disabled:cursor-not-allowed',
  secondary:
    'bg-white text-ink border border-[#B8C2CE] hover:bg-[#F7F9FB] disabled:opacity-50 disabled:cursor-not-allowed',
  'danger-outline':
    'bg-white text-rejected border border-rejected hover:bg-[#FDF2F2] disabled:opacity-50 disabled:cursor-not-allowed',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  fullWidth = false,
  className = '',
  children,
  ...rest
}) => {
  return (
    <button
      className={[
        'inline-flex items-center justify-center gap-2 rounded-control px-4 font-bold transition-colors',
        'min-h-[48px] lg:min-h-[40px] text-[0.9375rem]',
        variantClasses[variant],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
};
