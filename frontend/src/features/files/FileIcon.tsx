import { fileTypeFor, type FileCategory } from '@rankone/shared';
import {
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const CATEGORY_STYLE: Record<FileCategory, { icon: LucideIcon; className: string }> = {
  image: { icon: FileImage, className: 'bg-sky-500/10 text-sky-600 dark:text-sky-300' },
  pdf: { icon: FileText, className: 'bg-danger-soft text-danger' },
  document: { icon: FileText, className: 'bg-primary-soft text-primary' },
  spreadsheet: { icon: FileSpreadsheet, className: 'bg-success-soft text-success' },
  presentation: { icon: Presentation, className: 'bg-warning-soft text-warning' },
  archive: { icon: FileArchive, className: 'bg-surface-2 text-fg-muted' },
  text: { icon: FileType, className: 'bg-surface-2 text-fg-muted' },
};

const sizes = {
  sm: 'size-8 rounded-lg [&_svg]:size-4',
  md: 'size-10 rounded-xl [&_svg]:size-5',
};

/** Tinted tile for a file type. Pass `category`, or a file name to look it up. */
export function FileIcon({
  category,
  name,
  size = 'md',
  className,
}: {
  category?: FileCategory | null;
  name?: string;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const resolved = category ?? (name ? fileTypeFor(name)?.category : undefined) ?? null;
  const style = resolved
    ? CATEGORY_STYLE[resolved]
    : { icon: File, className: 'bg-surface-2 text-fg-subtle' };
  const Icon = style.icon;
  return (
    <span
      aria-hidden
      className={cn('flex shrink-0 items-center justify-center', sizes[size], style.className, className)}
    >
      <Icon />
    </span>
  );
}
