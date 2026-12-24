import { Compass } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router';
import { buttonClasses } from '@/components/ui/button';
import { Aurora } from '@/components/motion/Aurora';

export function NotFoundPage() {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6 text-center">
      <Aurora className="opacity-50" />
      <motion.p
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="text-gradient relative font-mono text-8xl font-semibold tracking-tighter"
      >
        404
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="relative"
      >
        <h1 className="mt-4 text-xl font-semibold tracking-tight">This page took a wrong turn</h1>
        <p className="mt-1 text-sm text-fg-muted">The link may be broken, or the page may have moved.</p>
        <Link to="/dashboard" className={buttonClasses('primary', 'lg', 'mt-6')}>
          <Compass className="size-4" /> Back to RankOne
        </Link>
      </motion.div>
    </div>
  );
}
