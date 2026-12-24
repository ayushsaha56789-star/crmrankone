import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { LogoMark } from '@/components/brand/Logo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Aurora } from '@/components/motion/Aurora';

const HIGHLIGHTS = [
  'Capture leads by hand, from a sheet or from LinkedIn',
  'Drag deals across a pipeline your whole team shares',
  'Roles and data scopes keep every workspace private',
];

/** Split layout: animated aurora brand panel + glass form card. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#0b0a1f] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <Aurora />
        <Link to="/" className="relative flex items-center gap-2.5" aria-label="RankOne home">
          <LogoMark className="size-9" />
          <span className="text-lg font-semibold tracking-tight">RankOne</span>
        </Link>
        <div className="relative max-w-md">
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            className="text-4xl leading-tight font-semibold tracking-tight text-balance"
          >
            The CRM that keeps your team{' '}
            <span className="bg-gradient-to-r from-indigo-300 via-fuchsia-300 to-pink-300 bg-clip-text text-transparent">
              one step ahead
            </span>
            .
          </motion.h2>
          <ul className="mt-8 space-y-3">
            {HIGHLIGHTS.map((h, i) => (
              <motion.li
                key={h}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.25 + i * 0.1, duration: 0.5 }}
                className="flex items-center gap-3 text-sm text-white/75"
              >
                <span className="flex size-5 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20">
                  <span className="size-1.5 rounded-full bg-indigo-300" />
                </span>
                {h}
              </motion.li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/40">© {new Date().getFullYear()} RankOne CRM</p>
      </aside>

      <main className="relative flex flex-col items-center justify-center overflow-hidden px-4 py-12 sm:px-8">
        <Aurora className="opacity-40 lg:hidden" />
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          className="glass relative w-full max-w-[420px] rounded-3xl border border-border p-6 shadow-pop sm:p-8"
        >
          <Link to="/" className="mb-6 flex items-center gap-2 lg:hidden" aria-label="RankOne home">
            <LogoMark className="size-8" />
            <span className="font-semibold tracking-tight">RankOne</span>
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-fg-muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </motion.div>
        {footer && <div className="relative mt-6 text-sm text-fg-muted">{footer}</div>}
      </main>
    </div>
  );
}
