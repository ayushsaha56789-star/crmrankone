import { cn, hueFrom, initials } from '@/lib/utils';

const sizes = {
  xs: 'size-5 text-[9px]',
  sm: 'size-6 text-[10px]',
  md: 'size-8 text-xs',
  lg: 'size-10 text-sm',
  xl: 'size-14 text-lg',
};

export function Avatar({
  name,
  size = 'md',
  className,
  title,
}: {
  name: string;
  size?: keyof typeof sizes;
  className?: string;
  title?: string;
}) {
  const hue = hueFrom(name);
  return (
    <span
      title={title ?? name}
      aria-hidden={title ? undefined : true}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold ring-2 ring-surface',
        sizes[size],
        className,
      )}
      style={{
        background: `linear-gradient(135deg, hsl(${hue} 85% 62%), hsl(${(hue + 40) % 360} 75% 48%))`,
        color: 'white',
      }}
    >
      {initials(name)}
    </span>
  );
}
