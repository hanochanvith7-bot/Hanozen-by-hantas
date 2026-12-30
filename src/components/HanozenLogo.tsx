import { useState } from 'react';

export const BRAND_COLORS = {
  hantasBlue: '#2563EB',
  hanozenRed: '#B91C1C',
} as const;

/**
 * Drop the original official logo files into these paths once provided,
 * and set each constant to the corresponding path string.
 * Do not invent or generate replacement geometric logos.
 */
export const OFFICIAL_LOGO_ASSETS: {
  hanozen: string | null;
  hantas: string | null;
} = {
  hanozen: '/assets/aistudio/1798102024391_b834de8a.png', // Official HANOZEN red geometric H logo
  hantas: '/assets/aistudio/1798101823375_e21e591b.png', // Official HANTAS blue geometric H logo
};

interface LogoSlotProps {
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<LogoSlotProps['size']>, string> = {
  sm: 'h-7 px-2 text-[9px] leading-none',
  md: 'h-9 px-2.5 text-[10px] leading-tight',
  lg: 'h-11 px-3 text-[11px] leading-tight',
};

const HANOZEN_ICON_SIZE_CLASSES: Record<NonNullable<LogoSlotProps['size']>, string> = {
  sm: 'h-8 w-8 p-1 rounded-md',
  md: 'h-10 w-10 p-1 rounded-md',
  lg: 'h-14 w-14 p-1.5 rounded-lg',
};

const HANOZEN_LOCKUP_SIZE_CLASSES: Record<NonNullable<LogoSlotProps['size']>, string> = {
  sm: 'h-11 aspect-[680/577] p-1 rounded-md',
  md: 'h-14 aspect-[680/577] p-1.5 rounded-md',
  lg: 'h-20 aspect-[680/577] p-2 rounded-lg',
};

const HANTAS_LOCKUP_SIZE_CLASSES: Record<NonNullable<LogoSlotProps['size']>, string> = {
  sm: 'h-11 w-11 p-1 rounded-md',
  md: 'h-14 w-14 p-1.5 rounded-md',
  lg: 'h-20 w-20 p-2 rounded-lg',
};

export function HanozenLogo({
  size = 'md',
  showLabel = true,
  className = '',
}: LogoSlotProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (OFFICIAL_LOGO_ASSETS.hanozen && !imgFailed) {
    return (
      <span
        className={`inline-flex items-center justify-center bg-[#F8FAFC] ring-1 ring-white/20 shadow-sm shrink-0 select-none ${
          showLabel ? HANOZEN_LOCKUP_SIZE_CLASSES[size] : HANOZEN_ICON_SIZE_CLASSES[size]
        } ${className}`}
      >
        <span className="relative block w-full h-full overflow-hidden">
          <img
            src={OFFICIAL_LOGO_ASSETS.hanozen}
            alt="HANOZEN official logo"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={
              showLabel
                ? 'absolute max-w-none w-[150.59%] h-[177.47%] -left-[25.29%] -top-[38.65%]'
                : 'absolute max-w-none w-[243.81%] h-[243.81%] -left-[71.90%] -top-[55.24%]'
            }
          />
        </span>
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label="Temporary placeholder for original HANOZEN red geometric H logo (#B91C1C)"
      title="Temporary placeholder — upload original HANOZEN red geometric H logo (#B91C1C)"
      className={`inline-flex items-center justify-center border border-dashed border-[#B91C1C] bg-[#B91C1C]/12 text-[#F8FAFC] font-mono uppercase tracking-wider rounded select-none shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      {showLabel ? 'HANOZEN Logo Pending' : 'HZ'}
    </span>
  );
}

export function HantasLogo({
  size = 'md',
  showLabel = true,
  className = '',
}: LogoSlotProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (OFFICIAL_LOGO_ASSETS.hantas && !imgFailed) {
    return (
      <span
        className={`inline-flex items-center justify-center bg-[#F7F8FA] ring-1 ring-white/20 shadow-sm shrink-0 select-none ${
          showLabel ? HANTAS_LOCKUP_SIZE_CLASSES[size] : HANOZEN_ICON_SIZE_CLASSES[size]
        } ${className}`}
      >
        <span className="relative block w-full h-full overflow-hidden">
          <img
            src={OFFICIAL_LOGO_ASSETS.hantas}
            alt="HANTAS official logo"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={
              showLabel
                ? 'absolute max-w-none w-[182.86%] h-[182.86%] -left-[41.61%] -top-[41.43%]'
                : 'absolute max-w-none w-[243.81%] h-[243.81%] -left-[71.79%] -top-[55.48%]'
            }
          />
        </span>
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label="Temporary placeholder for original HANTAS blue geometric H logo (#2563EB)"
      title="Temporary placeholder — upload original HANTAS blue geometric H logo (#2563EB)"
      className={`inline-flex items-center justify-center border border-dashed border-[#2563EB] bg-[#2563EB]/12 text-[#F8FAFC] font-mono uppercase tracking-wider rounded select-none shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      {showLabel ? 'HANTAS Logo Pending' : 'HT'}
    </span>
  );
}
