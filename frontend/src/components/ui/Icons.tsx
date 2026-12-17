import React from 'react';

interface IconProps {
  className?: string;
  size?: number;
}

const baseProps = (size: number, className: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
});

export const IconCheck: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export const IconX: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export const IconPause: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </svg>
);

export const IconClock: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);

export const IconArrowLeft: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M19 12H5M12 19l-7-7 7-7" />
  </svg>
);

export const IconQr: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <path d="M14 14h3v3h-3zM20 14v3h-1M14 20h7" />
  </svg>
);

export const IconDownload: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16" />
  </svg>
);

export const IconCamera: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
    <circle cx="12" cy="13" r="4" />
  </svg>
);

export const IconKeyboard: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8" />
  </svg>
);

export const IconBarChart: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M18 20V10M12 20V4M6 20v-6" />
  </svg>
);

export const IconUsers: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

export const IconUpload: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 15V3m0 0 4 4m-4-4-4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

export const IconFileText: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6M8 13h8M8 17h6" />
  </svg>
);

export const IconShield: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
);

export const IconAlertTriangle: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <path d="M12 9v4M12 17h.01" />
  </svg>
);

export const IconRefresh: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M23 4v6h-6M1 20v-6h6" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
);

export const IconLogOut: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconTrash: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
  </svg>
);

export const IconStore: React.FC<IconProps> = ({ size = 16, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6" />
  </svg>
);

export const IconMenu: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <svg {...baseProps(size, className)}>
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);
