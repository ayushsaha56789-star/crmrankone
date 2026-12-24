import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const controlClasses = cn(
  'w-full rounded-lg border border-border bg-surface text-sm text-fg placeholder:text-fg-subtle',
  'shadow-[0_1px_0_rgb(0_0_0/0.02)] transition-[border-color,box-shadow] duration-150',
  'hover:border-border-strong focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15',
  'disabled:cursor-not-allowed disabled:opacity-60',
  'aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/15',
);

export interface InputProps extends ComponentProps<'input'> {
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
}

export function Input({ className, leftIcon, rightSlot, ...props }: InputProps) {
  if (!leftIcon && !rightSlot) {
    return <input className={cn(controlClasses, 'h-9 px-3', className)} {...props} />;
  }
  return (
    <div className="relative">
      {leftIcon && (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-fg-subtle [&_svg]:size-4">
          {leftIcon}
        </span>
      )}
      <input
        className={cn(
          controlClasses,
          'h-9',
          leftIcon ? 'pl-9' : 'pl-3',
          rightSlot ? 'pr-10' : 'pr-3',
          className,
        )}
        {...props}
      />
      {rightSlot && <span className="absolute inset-y-0 right-1 flex items-center">{rightSlot}</span>}
    </div>
  );
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(controlClasses, 'min-h-24 resize-y px-3 py-2 leading-relaxed', className)}
      {...props}
    />
  );
}

export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        controlClasses,
        'h-9 appearance-none bg-[length:16px] bg-[right_0.6rem_center] bg-no-repeat pl-3 pr-9',
        "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238a8a9b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m7 15 5 5 5-5'/%3E%3Cpath d='m7 9 5-5 5 5'/%3E%3C/svg%3E\")]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}
