import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** Hide the visible title (still announced to screen readers). */
  hideTitle?: boolean;
}

const overlay = (
  <RadixDialog.Overlay asChild forceMount>
    <motion.div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[3px] dark:bg-black/60"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    />
  </RadixDialog.Overlay>
);

/** Centered modal with spring-in animation. Esc and overlay click close it. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  hideTitle,
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RadixDialog.Portal forceMount>
            {overlay}
            <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
              <RadixDialog.Content asChild forceMount aria-describedby={description ? undefined : undefined}>
                <motion.div
                  initial={{ opacity: 0, y: 16, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className={cn(
                    'pointer-events-auto relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-pop',
                    className,
                  )}
                >
                  <div
                    className={cn('flex items-start justify-between gap-4 px-5 pt-5', hideTitle && 'sr-only')}
                  >
                    <div>
                      <RadixDialog.Title className="text-base font-semibold tracking-tight">
                        {title}
                      </RadixDialog.Title>
                      {description ? (
                        <RadixDialog.Description className="mt-1 text-sm text-fg-muted">
                          {description}
                        </RadixDialog.Description>
                      ) : (
                        <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
                      )}
                    </div>
                    <RadixDialog.Close asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Close" className="-mr-2 -mt-1">
                        <X className="size-4" />
                      </Button>
                    </RadixDialog.Close>
                  </div>
                  {children && <div className="overflow-y-auto px-5 py-4">{children}</div>}
                  {footer && (
                    <div className="flex flex-col-reverse gap-2 border-t border-border bg-surface-2/50 px-5 py-3 sm:flex-row sm:justify-end">
                      {footer}
                    </div>
                  )}
                </motion.div>
              </RadixDialog.Content>
            </div>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}

interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Right-side sheet used for create/edit forms. Slides in over a blurred backdrop. */
export function Drawer({ open, onOpenChange, title, description, children, footer, className }: DrawerProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RadixDialog.Portal forceMount>
            {overlay}
            <RadixDialog.Content asChild forceMount>
              <motion.aside
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 38 }}
                className={cn(
                  'fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-border bg-surface shadow-pop',
                  className,
                )}
              >
                <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
                  <div>
                    <RadixDialog.Title className="text-base font-semibold tracking-tight">
                      {title}
                    </RadixDialog.Title>
                    <RadixDialog.Description
                      className={cn('mt-0.5 text-sm text-fg-muted', !description && 'sr-only')}
                    >
                      {description ?? title}
                    </RadixDialog.Description>
                  </div>
                  <RadixDialog.Close asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Close" className="-mr-2">
                      <X className="size-4" />
                    </Button>
                  </RadixDialog.Close>
                </header>
                <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
                {footer && (
                  <footer className="flex items-center justify-end gap-2 border-t border-border bg-surface-2/40 px-6 py-3">
                    {footer}
                  </footer>
                )}
              </motion.aside>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}

interface ConfirmProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'danger',
  loading,
  onConfirm,
}: ConfirmProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
