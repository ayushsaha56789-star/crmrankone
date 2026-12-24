import { cn, hueFrom } from '@/lib/utils';

const sizes = {
  xs: 'size-5 rounded-md text-[9px]',
  sm: 'size-7 rounded-lg text-[11px]',
  md: 'size-9 rounded-xl text-xs',
  lg: 'size-11 rounded-xl text-sm',
  xl: 'size-16 rounded-2xl text-xl',
};

function monogram(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

/**
 * Initials tile standing in for a company logo. No third-party favicon service:
 * that would leak which companies a workspace tracks.
 */
export function CompanyLogo({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const hue = hueFrom(name.toLowerCase());
  return (
    <span
      aria-hidden
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold tracking-tight select-none',
        sizes[size],
        className,
      )}
      style={{
        background: `linear-gradient(145deg, hsl(${hue} 70% 96%), hsl(${(hue + 25) % 360} 65% 88%))`,
        color: `hsl(${hue} 55% 32%)`,
        boxShadow: `inset 0 0 0 1px hsl(${hue} 40% 50% / 0.18)`,
      }}
    >
      <span className="dark:hidden">{monogram(name)}</span>
      <span
        className="absolute inset-0 hidden items-center justify-center dark:flex"
        style={{
          background: `linear-gradient(145deg, hsl(${hue} 45% 22%), hsl(${(hue + 25) % 360} 40% 15%))`,
          color: `hsl(${hue} 80% 80%)`,
        }}
      >
        {monogram(name)}
      </span>
    </span>
  );
}
