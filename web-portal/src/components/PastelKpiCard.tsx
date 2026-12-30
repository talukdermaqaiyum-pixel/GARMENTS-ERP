import React from 'react';

export type PastelKpiTone = 'teal' | 'amber' | 'emerald' | 'indigo';
export type PastelKpiGraphic = 'bars' | 'wave' | 'none';

export interface PastelKpiCardProps {
  title: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: {
    label: string;
    tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  };
  icon: React.ReactNode;
  tone: PastelKpiTone;
  graphic?: PastelKpiGraphic;
  onClick?: () => void;
  className?: string;
}

const TONE_STYLES: Record<
  PastelKpiTone,
  {
    card: string;
    hover: string;
    iconBg: string;
    bars: [string, string, string, string];
    waveStroke: string;
    waveId: string;
  }
> = {
  teal: {
    card: 'border-teal-100/90 bg-gradient-to-br from-[#E2F6F6] via-[#F2FBFB] to-white',
    hover: 'hover:border-teal-300',
    iconBg: 'bg-[#C3EFEF] text-[#0D8A8C]',
    bars: ['#99DFDD', '#81D4D2', '#63C7C5', '#3FB8B5'],
    waveStroke: '#0D8A8C',
    waveId: 'pkWaveTeal',
  },
  amber: {
    card: 'border-amber-100/90 bg-gradient-to-br from-[#FEF5E2] via-[#FFFBF0] to-white',
    hover: 'hover:border-amber-300',
    iconBg: 'bg-[#FCE6B9] text-[#B45309]',
    bars: ['#FDE68A', '#FCD34D', '#FBBF24', '#F59E0B'],
    waveStroke: '#F59E0B',
    waveId: 'pkWaveAmber',
  },
  emerald: {
    card: 'border-emerald-100/90 bg-gradient-to-br from-[#E5F7ED] via-[#F3FCF7] to-white',
    hover: 'hover:border-emerald-300',
    iconBg: 'bg-[#C6F0D8] text-[#15803D]',
    bars: ['#A7F3D0', '#6EE7B7', '#34D399', '#10B981'],
    waveStroke: '#10B981',
    waveId: 'pkWaveEmerald',
  },
  indigo: {
    card: 'border-indigo-100/90 bg-gradient-to-br from-[#EFEAFE] via-[#F7F5FF] to-white',
    hover: 'hover:border-indigo-300',
    iconBg: 'bg-[#DDD6FE] text-[#5B21B6]',
    bars: ['#DDD6FE', '#C4B5FD', '#A78BFA', '#8B5CF6'],
    waveStroke: '#8B5CF6',
    waveId: 'pkWaveIndigo',
  },
};

const BADGE_STYLES: Record<NonNullable<PastelKpiCardProps['badge']>['tone'], string> = {
  success: 'bg-emerald-100 text-emerald-700',
  warning: 'bg-amber-100 text-amber-800',
  danger: 'bg-red-100 text-red-700',
  info: 'bg-blue-100 text-blue-700',
  neutral: 'bg-slate-100 text-slate-700',
};

export const PastelKpiCard: React.FC<PastelKpiCardProps> = ({
  title,
  value,
  subtitle,
  badge,
  icon,
  tone,
  graphic = 'bars',
  onClick,
  className = '',
}) => {
  const palette = TONE_STYLES[tone];

  const innerContent = (
    <>
      {graphic === 'bars' && (
        <svg
          viewBox="0 0 64 46"
          className="pointer-events-none absolute bottom-3 right-3.5 h-11 w-16 opacity-60"
          aria-hidden="true"
        >
          <rect x="4" y="28" width="9" height="16" rx="2.5" fill={palette.bars[0]} />
          <rect x="18" y="20" width="9" height="24" rx="2.5" fill={palette.bars[1]} />
          <rect x="32" y="12" width="9" height="32" rx="2.5" fill={palette.bars[2]} />
          <rect x="46" y="4" width="9" height="40" rx="2.5" fill={palette.bars[3]} />
        </svg>
      )}

      {graphic === 'wave' && (
        <svg
          viewBox="0 0 80 44"
          className="pointer-events-none absolute bottom-3 right-3 h-11 w-20 opacity-65"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={palette.waveId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.waveStroke} stopOpacity="0.42" />
              <stop offset="100%" stopColor={palette.waveStroke} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path
            d="M2 34 C16 28, 24 20, 38 22 C52 24, 62 11, 76 14 L76 42 L2 42 Z"
            fill={`url(#${palette.waveId})`}
          />
          <path
            d="M2 34 C16 28, 24 20, 38 22 C52 24, 62 11, 76 14"
            fill="none"
            stroke={palette.waveStroke}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      )}

      <div className="relative z-10 flex items-start gap-3.5">
        <div
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${palette.iconBg}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-slate-700">{title}</div>
          <div className="tnum mt-1 text-[26px] font-extrabold leading-tight text-slate-900 sm:text-[28px]">
            {value}
          </div>
          {(badge || subtitle) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {badge && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${BADGE_STYLES[badge.tone]}`}
                >
                  {badge.label}
                </span>
              )}
              {subtitle && (
                <span className="tnum text-[11px] font-medium text-slate-500">{subtitle}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );

  const baseClass = `mes-card relative overflow-hidden rounded-2xl border p-5 text-left ${palette.card} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} group w-full transition hover:-translate-y-0.5 ${palette.hover}`}
      >
        {innerContent}
      </button>
    );
  }

  return <div className={baseClass}>{innerContent}</div>;
};
