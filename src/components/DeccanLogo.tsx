import React from 'react';

interface DeccanLogoProps {
  variant?: 'color' | 'white' | 'dark' | 'icon';
  showTagline?: boolean;
  className?: string;
  compact?: boolean;
}

export const DeccanLogo: React.FC<DeccanLogoProps> = ({
  variant = 'color',
  showTagline = false,
  className = '',
  compact = false,
}) => {
  const isWhite = variant === 'white';
  const mainColor = isWhite ? '#FFFFFF' : '#005EB8';
  const accentColor = isWhite ? '#E0F4FF' : '#00B4DB';
  const taglineColor = isWhite ? '#CBD5E1' : '#64748B';
  const dividerColor = isWhite ? 'rgba(255,255,255,0.3)' : '#CBD5E1';

  const symbol = (
    <svg
      viewBox="0 0 120 110"
      className={compact ? 'h-8 w-9 shrink-0 sm:h-9 sm:w-10' : 'h-11 w-12 shrink-0'}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`deccan-swoosh-${variant}`} x1="8" y1="85" x2="108" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isWhite ? '#FFFFFF' : '#005EB8'} />
          <stop offset="60%" stopColor={isWhite ? '#D8F3FF' : '#00B4DB'} />
          <stop offset="100%" stopColor={isWhite ? '#FFFFFF' : '#0088CC'} />
        </linearGradient>
      </defs>
      {/* Bold Geometric D Frame */}
      <path
        d="M28 16H60C83.5 16 101 32 101 53.5C101 75 83.5 91 60 91H28V76H58.5C73.5 76 84 66.5 84 53.5C84 40.5 73.5 31 58.5 31H28V16Z"
        fill={mainColor}
      />
      <rect x="28" y="16" width="16" height="22" rx="2" fill={mainColor} />
      <rect x="28" y="70" width="16" height="21" rx="2" fill={mainColor} />

      {/* Inner Medical Cross */}
      <path
        d="M44 37H58V48H69V62H58V73H44V62H33V48H44V37Z"
        fill={mainColor}
      />
      <path
        d="M46 39H56V49H66V59H56V69H46V59H36V49H46V39Z"
        fill={isWhite ? '#E0F4FF' : '#0086D4'}
        fillOpacity={isWhite ? '0.28' : '0.35'}
      />

      {/* Circular Wrapping Swoosh */}
      <path
        d="M25 32C11 45 7 66 19 80C32 95 62 99 88 81C102 71 110 56 112 43C104 61 88 74 66 79C42 84 22 75 18 60C15 50 18 40 25 32Z"
        fill={`url(#deccan-swoosh-${variant})`}
      />
    </svg>
  );

  if (variant === 'icon') {
    return <span className={`inline-flex items-center justify-center ${className}`}>{symbol}</span>;
  }

  return (
    <span className={`inline-flex items-center select-none ${compact ? 'gap-2 sm:gap-3' : 'gap-3'} ${className}`}>
      {symbol}
      <span className="flex flex-col leading-none">
        <span
          className={`font-heading font-extrabold tracking-tight ${compact ? 'text-base sm:text-lg' : 'text-xl'}`}
          style={{ color: mainColor }}
        >
          DECCAN
        </span>
        <span
          className={`font-heading font-semibold ${compact ? 'text-[9px] tracking-[0.2em] sm:text-[10px] sm:tracking-[0.28em]' : 'text-[11px] tracking-[0.28em]'} mt-0.5`}
          style={{ color: accentColor }}
        >
          ENTERPRISES
        </span>
        {showTagline && (
          <>
            <span className="my-1 h-px w-full" style={{ backgroundColor: dividerColor }} />
            <span className="text-[10px] font-medium tracking-normal" style={{ color: taglineColor }}>
              Delivering Quality Healthcare Products with Trust.
            </span>
          </>
        )}
      </span>
    </span>
  );
};
