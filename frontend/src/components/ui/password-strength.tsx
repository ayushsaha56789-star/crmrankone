import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

/** Rough 0–4 score: length first, then variety. The server enforces the real policy. */
export function scorePassword(password: string): number {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 10) score++;
  if (password.length >= 14) score++;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes >= 2) score++;
  if (classes >= 3 && password.length >= 12) score++;
  if (/^(.)\1+$/.test(password) || /^(password|qwerty|123456)/i.test(password)) score = Math.min(score, 1);
  return Math.min(score, 4);
}

const LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
const COLORS = ['var(--border-strong)', 'var(--danger)', 'var(--warning)', '#3b82f6', 'var(--success)'];

export function PasswordStrength({ password, className }: { password: string; className?: string }) {
  const score = scorePassword(password);
  return (
    <div className={cn('flex items-center gap-3', className)} aria-live="polite">
      <div className="flex flex-1 gap-1">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
            <motion.div
              className="h-full rounded-full"
              initial={false}
              animate={{ width: score >= i ? '100%' : '0%', backgroundColor: COLORS[score] }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            />
          </div>
        ))}
      </div>
      <span className="w-16 text-right text-xs text-fg-subtle">{password ? LABELS[score] : ''}</span>
    </div>
  );
}
