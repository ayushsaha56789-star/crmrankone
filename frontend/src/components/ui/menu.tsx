import * as Dropdown from '@radix-ui/react-dropdown-menu';
import * as RadixPopover from '@radix-ui/react-popover';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { Check } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

const surface =
  'z-50 min-w-44 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-pop animate-pop-in origin-[var(--radix-dropdown-menu-content-transform-origin)]';

export const Menu = Dropdown.Root;
export const MenuTrigger = Dropdown.Trigger;
export const MenuGroup = Dropdown.Group;
export const MenuRadioGroup = Dropdown.RadioGroup;

export function MenuContent({
  className,
  align = 'end',
  sideOffset = 6,
  ...props
}: ComponentProps<typeof Dropdown.Content>) {
  return (
    <Dropdown.Portal>
      <Dropdown.Content align={align} sideOffset={sideOffset} className={cn(surface, className)} {...props} />
    </Dropdown.Portal>
  );
}

const itemClasses =
  'relative flex h-8 cursor-default select-none items-center gap-2 rounded-lg px-2 text-sm text-fg outline-none transition-colors data-[highlighted]:bg-surface-2 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-fg-subtle';

export function MenuItem({
  className,
  danger,
  ...props
}: ComponentProps<typeof Dropdown.Item> & { danger?: boolean }) {
  return (
    <Dropdown.Item
      className={cn(
        itemClasses,
        danger && 'text-danger data-[highlighted]:bg-danger-soft [&_svg]:text-danger',
        className,
      )}
      {...props}
    />
  );
}

export function MenuRadioItem({ className, children, ...props }: ComponentProps<typeof Dropdown.RadioItem>) {
  return (
    <Dropdown.RadioItem className={cn(itemClasses, 'pr-8', className)} {...props}>
      {children}
      <Dropdown.ItemIndicator className="absolute right-2 flex items-center">
        <Check className="!text-primary" />
      </Dropdown.ItemIndicator>
    </Dropdown.RadioItem>
  );
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof Dropdown.Label>) {
  return (
    <Dropdown.Label
      className={cn('px-2 pt-1.5 pb-1 text-[11px] font-medium text-fg-subtle', className)}
      {...props}
    />
  );
}

export function MenuSeparator({ className }: { className?: string }) {
  return <Dropdown.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} />;
}

/* ---------- Popover ---------- */
export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverClose = RadixPopover.Close;
export const PopoverAnchor = RadixPopover.Anchor;

export function PopoverContent({
  className,
  align = 'start',
  sideOffset = 6,
  ...props
}: ComponentProps<typeof RadixPopover.Content>) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-50 rounded-xl border border-border bg-surface p-2 shadow-pop outline-none animate-pop-in',
          className,
        )}
        {...props}
      />
    </RadixPopover.Portal>
  );
}

/* ---------- Tooltip ---------- */
export const TooltipProvider = RadixTooltip.Provider;

export function Tooltip({
  content,
  children,
  side = 'top',
  disabled,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
}) {
  if (disabled) return <>{children}</>;
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={8}
          className="z-[60] rounded-md bg-fg px-2 py-1 text-xs font-medium text-bg shadow-lift animate-pop-in"
        >
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
