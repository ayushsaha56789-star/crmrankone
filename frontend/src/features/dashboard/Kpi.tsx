import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { fadeUp } from '@/components/motion/variants';
import { Card } from '@/components/ui/card';

/** A KPI tile: label, icon, an animated number and a footer line. Null shows a dash (no data yet). */
export function Kpi({
  label,
  icon,
  value,
  format,
  footer,
  accent,
}: {
  label: string;
  icon: ReactNode;
  value: number | null;
  format?: (n: number) => string;
  footer?: ReactNode;
  accent: string;
}) {
  return (
    <motion.div
      variants={fadeUp}
      whileHover={{ y: -3 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
    >
      <Card className="group relative h-full overflow-hidden p-5 transition-shadow hover:shadow-lift">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-60"
          style={{ backgroundColor: accent }}
        />
        <div className="relative flex items-center justify-between">
          <span className="text-[13px] font-medium text-fg-muted">{label}</span>
          <span
            className="flex size-8 items-center justify-center rounded-lg [&_svg]:size-4"
            style={{ backgroundColor: `${accent}1a`, color: accent }}
          >
            {icon}
          </span>
        </div>
        {value === null ? (
          <span className="relative mt-3 block font-mono text-[28px] font-semibold tracking-tight text-fg-subtle">
            —
          </span>
        ) : (
          <AnimatedNumber
            value={value}
            format={format}
            className="relative mt-3 block font-mono text-[28px] font-semibold tracking-tight tabular"
          />
        )}
        {footer && <div className="relative mt-1 text-xs text-fg-subtle">{footer}</div>}
      </Card>
    </motion.div>
  );
}
