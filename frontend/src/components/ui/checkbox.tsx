import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface CheckboxProps {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean) => void;
  label: string;
  className?: string;
  disabled?: boolean;
}

/** Accessible checkbox with an animated check mark. */
export function Checkbox({ checked, onCheckedChange, label, className, disabled }: CheckboxProps) {
  const on = checked === true;
  const mixed = checked === 'indeterminate';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? 'mixed' : on}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onCheckedChange(!on);
      }}
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150 disabled:opacity-50',
        on || mixed
          ? 'border-primary bg-primary text-white'
          : 'border-border-strong bg-surface hover:border-primary',
        className,
      )}
    >
      <svg
        viewBox="0 0 16 16"
        className="size-3"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {mixed ? (
          <motion.path
            d="M4 8h8"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.15 }}
          />
        ) : (
          <motion.path
            d="M3.5 8.5 6.5 11.5 12.5 4.5"
            initial={false}
            animate={{ pathLength: on ? 1 : 0, opacity: on ? 1 : 0 }}
            transition={{ duration: 0.18 }}
          />
        )}
      </svg>
    </button>
  );
}
