import { motion } from 'motion/react';
import { LogoMark } from '@/components/brand/Logo';

/** Branded splash shown while the session is restored from the refresh cookie. */
export function Splash() {
  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center bg-bg"
      role="status"
      aria-live="polite"
    >
      <motion.div
        initial={{ scale: 0.7, opacity: 0, rotate: -8 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        className="relative"
      >
        <motion.div
          className="absolute inset-0 rounded-[14px] bg-primary/40 blur-xl"
          animate={{ opacity: [0.3, 0.8, 0.3], scale: [0.9, 1.15, 0.9] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        />
        <LogoMark className="relative size-14" />
      </motion.div>
      <div className="mt-6 h-1 w-28 overflow-hidden rounded-full bg-surface-3">
        <motion.div
          className="h-full w-1/2 rounded-full bg-primary"
          animate={{ x: ['-100%', '200%'] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>
      <span className="sr-only">Loading RankOne</span>
    </div>
  );
}
