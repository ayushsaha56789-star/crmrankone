import { cn } from '@/lib/utils';

/** Slow-moving gradient mesh used behind the auth screens. Pure CSS, GPU-friendly. */
export function Aurora({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <div className="absolute inset-0 grid-dots opacity-40 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_75%)]" />
      <div className="absolute -top-1/3 -left-1/4 h-[70vmax] w-[70vmax] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(80,70,229,0.38),transparent_60%)] blur-3xl" />
      <div
        className="absolute -right-1/4 -bottom-1/3 h-[65vmax] w-[65vmax] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.3),transparent_60%)] blur-3xl"
        style={{ animationDelay: '-6s', animationDuration: '22s' }}
      />
      <div
        className="absolute top-1/4 right-1/4 h-[40vmax] w-[40vmax] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.18),transparent_60%)] blur-3xl"
        style={{ animationDelay: '-12s', animationDuration: '26s' }}
      />
    </div>
  );
}
