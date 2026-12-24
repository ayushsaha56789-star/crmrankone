import { useId } from 'react';
import { cn } from '@/lib/utils';

/** RankOne mark: a rounded square with a stylised "R" climbing to a dot (rank #1). */
export function LogoMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7C74FF" />
          <stop offset="1" stopColor="#4038B7" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id}-g)`} />
      <path
        d="M10 22V10h6.5a4 4 0 0 1 1.2 7.8L22 22h-3.6l-3.8-3.9H13.2V22H10Zm3.2-6.7h3.1a1.3 1.3 0 0 0 0-2.6h-3.1v2.6Z"
        fill="#fff"
      />
      <circle cx="23" cy="9.5" r="2" fill="#fff" fillOpacity=".85" />
    </svg>
  );
}

export function Logo({ className, collapsed }: { className?: string; collapsed?: boolean }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <LogoMark className="size-8 shrink-0 drop-shadow-[0_4px_12px_rgba(80,70,229,0.35)]" />
      {!collapsed && (
        <span className="text-[15px] font-semibold tracking-tight">
          Rank<span className="text-primary">One</span>
        </span>
      )}
    </span>
  );
}
