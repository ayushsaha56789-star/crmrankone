import {
  DEFAULT_MAX_FILE_MB,
  FILE_ACCEPT,
  FILE_CATEGORY_LABELS,
  type FileDTO,
  type RelatedType,
} from '@rankone/shared';
import {
  Check,
  CloudUpload,
  Download,
  Ellipsis,
  Eye,
  ExternalLink,
  Paperclip,
  Pencil,
  RotateCw,
  Trash,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Tooltip } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { downloadFromUrl } from '@/lib/download';
import { RELATED_EDIT_PERMISSION, THIS_RECORD } from '@/lib/related';
import { cn, formatDateTime, formatRelative } from '@/lib/utils';
import { getFileUrl, useDeleteFile, useFiles, useRenameFile, useStorageUsage } from './api';
import { FileIcon } from './FileIcon';
import { ImageLightbox } from './ImageLightbox';
import { useUploadQueue, type UploadItem, type UploadQueue } from './upload-queue';
import { formatBytes, splitFileName } from './utils';

const MIB = 1024 * 1024;

/* ---------- Opening files ---------- */

async function downloadFile(file: FileDTO) {
  try {
    const { url } = await getFileUrl(file.id, 'attachment');
    downloadFromUrl(url);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Couldn't download the file");
  }
}

/**
 * Opens a PDF in a new tab. The tab is opened synchronously (inside the click)
 * so pop-up blockers allow it, then pointed at the signed URL once it arrives.
 */
async function openInNewTab(file: FileDTO) {
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  try {
    const { url } = await getFileUrl(file.id, 'inline');
    if (tab) tab.location.href = url;
    else window.open(url, '_blank', 'noopener');
  } catch (error) {
    tab?.close();
    toast.error(error instanceof Error ? error.message : "Couldn't open the file");
  }
}

/* ---------- Upload queue ---------- */

function UploadRow({ item, queue }: { item: UploadItem; queue: UploadQueue }) {
  const pct = Math.round(item.progress * 100);
  const status =
    item.status === 'queued'
      ? 'Waiting…'
      : item.status === 'uploading'
        ? pct >= 100
          ? 'Checking the file…'
          : `Uploading · ${pct}%`
        : item.status === 'done'
          ? 'Uploaded'
          : item.error;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: -6, height: 0 }}
      animate={{ opacity: 1, y: 0, height: 'auto' }}
      exit={{ opacity: 0, x: 16, height: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      className="overflow-hidden"
    >
      <div
        className={cn(
          'flex items-center gap-3 rounded-xl border px-3 py-2.5',
          item.status === 'error' ? 'border-danger/30 bg-danger-soft/40' : 'border-border bg-surface-2/40',
        )}
      >
        <FileIcon name={item.name} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm font-medium">{item.name}</p>
            <span className="shrink-0 text-xs text-fg-subtle tabular">{formatBytes(item.size)}</span>
          </div>
          <p
            className={cn(
              'mt-0.5 truncate text-xs',
              item.status === 'error'
                ? 'text-danger'
                : item.status === 'done'
                  ? 'text-success'
                  : 'text-fg-subtle',
            )}
            role={item.status === 'error' ? 'alert' : undefined}
          >
            {status}
          </p>
          {(item.status === 'uploading' || item.status === 'queued' || item.status === 'done') && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-border">
              <motion.div
                className={cn('h-full rounded-full', item.status === 'done' ? 'bg-success' : 'bg-primary')}
                initial={{ width: 0 }}
                animate={{ width: `${item.status === 'done' ? 100 : pct}%` }}
                transition={{ type: 'spring', stiffness: 120, damping: 24 }}
              />
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {item.status === 'done' ? (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 600, damping: 20 }}
              className="flex size-7 items-center justify-center rounded-full bg-success-soft text-success"
            >
              <Check className="size-4" />
            </motion.span>
          ) : item.status === 'error' ? (
            <>
              {item.retryable && (
                <Tooltip content="Try again">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Retry ${item.name}`}
                    onClick={() => queue.retry(item.id)}
                  >
                    <RotateCw className="size-3.5" />
                  </Button>
                </Tooltip>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Dismiss ${item.name}`}
                onClick={() => queue.dismiss(item.id)}
              >
                <X className="size-3.5" />
              </Button>
            </>
          ) : (
            <Tooltip content="Cancel upload">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Cancel ${item.name}`}
                onClick={() => queue.cancel(item.id)}
              >
                <X className="size-3.5" />
              </Button>
            </Tooltip>
          )}
        </div>
      </div>
    </motion.li>
  );
}

/* ---------- File rows ---------- */

function Thumb({ file, onError }: { file: FileDTO; onError: () => void }) {
  const [failed, setFailed] = useState(false);
  if (file.category === 'image' && file.thumbnailUrl && !failed) {
    return (
      <img
        src={file.thumbnailUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => {
          setFailed(true);
          onError();
        }}
        className="size-10 shrink-0 rounded-xl border border-border bg-surface-2 object-cover"
      />
    );
  }
  return <FileIcon category={file.category} />;
}

function RenameForm({
  file,
  saving,
  onSave,
  onCancel,
}: {
  file: FileDTO;
  saving: boolean;
  onSave: (base: string) => void;
  onCancel: () => void;
}) {
  const { base, ext } = splitFileName(file.name);
  const [value, setValue] = useState(base);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = value.trim();
    if (!next || next === base) onCancel();
    else onSave(next);
  };
  return (
    <form
      onSubmit={submit}
      className="flex min-w-0 flex-1 items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="relative min-w-0 flex-1">
        <Input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            onCancel();
          }}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="File name"
          maxLength={190}
          className={cn('h-8', ext && 'pr-14')}
          disabled={saving}
        />
        {ext && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-fg-subtle">
            .{ext}
          </span>
        )}
      </div>
      <Button type="submit" size="icon-xs" variant="soft" aria-label="Save name" loading={saving}>
        <Check className="size-3.5" />
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label="Cancel rename"
        onClick={onCancel}
        disabled={saving}
      >
        <X className="size-3.5" />
      </Button>
    </form>
  );
}

function FileRow({
  file,
  index,
  renaming,
  saving,
  onOpen,
  onPreview,
  onStartRename,
  onRename,
  onCancelRename,
  onDelete,
  onThumbError,
}: {
  file: FileDTO;
  index: number;
  renaming: boolean;
  saving: boolean;
  onOpen: () => void;
  onPreview: () => void;
  onStartRename: () => void;
  onRename: (base: string) => void;
  onCancelRename: () => void;
  onDelete: () => void;
  onThumbError: () => void;
}) {
  const canPreview = file.previewable && (file.category === 'image' || file.category === 'pdf');
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -12, height: 0, marginTop: 0 }}
      transition={{ delay: Math.min(index * 0.025, 0.3), type: 'spring', stiffness: 420, damping: 36 }}
      className="group overflow-hidden"
    >
      <div className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface-2/70">
        <button
          type="button"
          onClick={onOpen}
          tabIndex={-1}
          aria-hidden
          className="shrink-0 transition-transform group-hover:scale-[1.04]"
        >
          <Thumb file={file} onError={onThumbError} />
        </button>
        {renaming ? (
          <RenameForm file={file} saving={saving} onSave={onRename} onCancel={onCancelRename} />
        ) : (
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpen}
              className="block max-w-full truncate text-left text-sm font-medium text-fg hover:text-primary"
              title={file.name}
            >
              {file.name}
            </button>
            <p className="truncate text-xs text-fg-subtle">
              {FILE_CATEGORY_LABELS[file.category]} · {formatBytes(file.size)} ·{' '}
              {file.uploadedBy?.fullName ?? 'Someone'} ·{' '}
              <time dateTime={file.createdAt} title={formatDateTime(file.createdAt)}>
                {formatRelative(file.createdAt)}
              </time>
            </p>
          </div>
        )}
        {!renaming && (
          <div className="flex shrink-0 items-center gap-0.5 transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
            {canPreview && (
              <Tooltip content={file.category === 'pdf' ? 'Open in a new tab' : 'Preview'}>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Preview ${file.name}`}
                  onClick={onPreview}
                >
                  {file.category === 'pdf' ? (
                    <ExternalLink className="size-3.5" />
                  ) : (
                    <Eye className="size-3.5" />
                  )}
                </Button>
              </Tooltip>
            )}
            <Tooltip content="Download">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Download ${file.name}`}
                onClick={() => void downloadFile(file)}
              >
                <Download className="size-3.5" />
              </Button>
            </Tooltip>
            {(file.canRename || file.canDelete) && (
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="ghost" size="icon-xs" aria-label={`More actions for ${file.name}`}>
                    <Ellipsis className="size-4" />
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  {file.canRename && (
                    <MenuItem onSelect={onStartRename}>
                      <Pencil /> Rename
                    </MenuItem>
                  )}
                  {file.canRename && file.canDelete && <MenuSeparator />}
                  {file.canDelete && (
                    <MenuItem danger onSelect={onDelete}>
                      <Trash /> Delete
                    </MenuItem>
                  )}
                </MenuContent>
              </Menu>
            )}
          </div>
        )}
      </div>
    </motion.li>
  );
}

/* ---------- Drop zone ---------- */

function DropZone({
  compact,
  maxBytes,
  onBrowse,
}: {
  compact: boolean;
  maxBytes: number;
  onBrowse: () => void;
}) {
  const limit = formatBytes(maxBytes);
  if (compact) {
    return (
      <button
        type="button"
        onClick={onBrowse}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong px-4 py-3 text-sm text-fg-muted transition-colors hover:border-primary/50 hover:bg-primary-soft/40 hover:text-fg"
      >
        <CloudUpload className="size-4 text-primary" />
        <span>
          Drop files here or <span className="font-medium text-primary">browse</span>
        </span>
        <span className="hidden text-xs text-fg-subtle sm:inline">· up to {limit} each</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onBrowse}
      className="group/zone relative flex w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-border-strong px-6 py-10 text-center transition-colors hover:border-primary/50 hover:bg-primary-soft/30"
    >
      <div aria-hidden className="grid-dots pointer-events-none absolute inset-0 opacity-[0.12]" />
      <motion.span
        animate={{ y: [0, -4, 0] }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
        className="relative mb-3 flex size-12 items-center justify-center rounded-2xl border border-border bg-surface text-primary shadow-lift"
      >
        <CloudUpload className="size-5" />
      </motion.span>
      <span className="relative text-[15px] font-semibold tracking-tight">
        Drop files here or <span className="text-primary">browse</span>
      </span>
      <span className="relative mt-1 max-w-sm text-sm text-fg-muted">
        PDFs, images, Office documents, CSV and ZIP files, up to {limit} each.
      </span>
    </button>
  );
}

/* ---------- Panel ---------- */

function FilesPanelInner({
  parentType,
  parentId,
  label,
}: {
  parentType: RelatedType;
  parentId: string;
  label: string;
}) {
  const canUpload = usePermission(RELATED_EDIT_PERMISSION[parentType]);
  const files = useFiles(parentType, parentId);
  const usage = useStorageUsage();
  const { queue, items: uploads } = useUploadQueue(parentType, parentId);
  const rename = useRenameFile(parentType, parentId);
  const remove = useDeleteFile(parentType, parentId);
  const inputRef = useRef<HTMLInputElement>(null);
  const refetchedOnce = useRef(false);
  const [dragDepth, setDragDepth] = useState(0);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<FileDTO | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const list = files.data?.pages.flatMap((p) => p.results) ?? [];
  const total = files.data?.pages[0]?.totalResults ?? 0;
  const images = list.filter((f) => f.category === 'image' && f.previewable);
  const maxFileBytes = usage.data?.maxFileBytes ?? DEFAULT_MAX_FILE_MB * MIB;
  const dragging = dragDepth > 0;

  const addFiles = (picked: FileList | File[] | null) => {
    const selected = picked ? Array.from(picked) : [];
    if (!selected.length) return;
    queue.add(selected, {
      maxFileBytes,
      remainingBytes:
        usage.data && usage.data.limitBytes !== null ? usage.data.limitBytes - usage.data.usedBytes : null,
    });
  };

  const isFileDrag = (e: DragEvent) => canUpload && Array.from(e.dataTransfer.types).includes('Files');

  const open = (file: FileDTO) => {
    if (file.category === 'image' && file.previewable)
      setPreviewIndex(images.findIndex((f) => f.id === file.id));
    else if (file.category === 'pdf' && file.previewable) void openInNewTab(file);
    else void downloadFile(file);
  };

  const onThumbError = () => {
    // Thumbnail links expire; refresh the list once to get new ones.
    if (refetchedOnce.current) return;
    refetchedOnce.current = true;
    void files.refetch();
  };

  const usageLine = usage.data
    ? usage.data.limitBytes !== null
      ? `${formatBytes(usage.data.usedBytes)} of ${formatBytes(usage.data.limitBytes)} used`
      : `${formatBytes(usage.data.usedBytes)} used`
    : null;
  const errorCount = uploads.filter((u) => u.status === 'error').length;

  return (
    <Card
      className="relative"
      onDragEnter={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        setDragDepth((d) => d + 1);
      }}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!isFileDrag(e)) return;
        setDragDepth((d) => Math.max(0, d - 1));
      }}
      onDrop={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        setDragDepth(0);
        addFiles(e.dataTransfer.files);
      }}
    >
      <CardHeader>
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2">
            Files
            {total > 0 && (
              <span className="rounded-full bg-surface-2 px-1.5 text-[11px] font-normal text-fg-muted tabular">
                {total}
              </span>
            )}
          </CardTitle>
          <p className="mt-0.5 text-xs text-pretty text-fg-subtle">
            {usageLine
              ? `Workspace storage: ${usageLine}`
              : 'Proposals, contracts and anything else worth keeping'}
          </p>
        </div>
        {canUpload && (
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<CloudUpload className="size-3.5" />}
            onClick={() => inputRef.current?.click()}
          >
            Upload
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-3 pt-4">
        {canUpload && (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={FILE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {(list.length > 0 || files.isLoading || uploads.length > 0) && (
              <DropZone compact maxBytes={maxFileBytes} onBrowse={() => inputRef.current?.click()} />
            )}
          </>
        )}

        <AnimatePresence initial={false}>
          {uploads.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              {errorCount > 1 && (
                <div className="mb-1.5 flex justify-end">
                  <Button variant="ghost" size="xs" onClick={() => queue.clearErrors()}>
                    Clear {errorCount} failed
                  </Button>
                </div>
              )}
              <ul className="space-y-2" aria-label="Uploads">
                <AnimatePresence initial={false}>
                  {uploads.map((item) => (
                    <UploadRow key={item.id} item={item} queue={queue} />
                  ))}
                </AnimatePresence>
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        {files.isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-2">
                <Skeleton className="size-10 rounded-xl" />
                <div className="space-y-1.5">
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-2.5 w-32" />
                </div>
              </div>
            ))}
          </div>
        ) : files.isError ? (
          <EmptyState
            className="py-8"
            icon={<Paperclip />}
            title="Couldn't load files"
            description={files.error.message}
            action={
              <Button variant="secondary" onClick={() => void files.refetch()}>
                Try again
              </Button>
            }
          />
        ) : list.length === 0 ? (
          uploads.length > 0 ? null : canUpload ? (
            <DropZone compact={false} maxBytes={maxFileBytes} onBrowse={() => inputRef.current?.click()} />
          ) : (
            <EmptyState
              className="py-8"
              icon={<Paperclip />}
              title="No files yet"
              description={`Files your team adds to ${label} will show up here.`}
            />
          )
        ) : (
          <>
            <ul className="-mx-2 space-y-0.5" aria-label={`Files on ${label}`}>
              <AnimatePresence initial={false}>
                {list.map((file, i) => (
                  <FileRow
                    key={file.id}
                    file={file}
                    index={i}
                    renaming={renamingId === file.id}
                    saving={rename.isPending && renamingId === file.id}
                    onOpen={() => open(file)}
                    onPreview={() => open(file)}
                    onStartRename={() => setRenamingId(file.id)}
                    onCancelRename={() => setRenamingId(null)}
                    onRename={(name) =>
                      rename.mutate(
                        { id: file.id, name },
                        {
                          onSuccess: (updated) => {
                            setRenamingId(null);
                            toast.success(`Renamed to ${updated.name}`);
                          },
                        },
                      )
                    }
                    onDelete={() => setToDelete(file)}
                    onThumbError={onThumbError}
                  />
                ))}
              </AnimatePresence>
            </ul>
            {files.hasNextPage && (
              <div className="flex justify-center pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={files.isFetchingNextPage}
                  onClick={() => void files.fetchNextPage()}
                >
                  Show more ({total - list.length})
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center rounded-2xl bg-primary-soft/80 ring-2 ring-primary ring-inset backdrop-blur-[2px]"
          >
            <motion.span
              initial={{ scale: 0.8, y: 6 }}
              animate={{ scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
              className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-fg shadow-pop"
            >
              <CloudUpload className="size-6" />
            </motion.span>
            <p className="text-sm font-semibold text-primary">Drop to upload to {label}</p>
          </motion.div>
        )}
      </AnimatePresence>

      <ImageLightbox
        images={images}
        index={previewIndex}
        onIndexChange={setPreviewIndex}
        onClose={() => setPreviewIndex(null)}
        onDownload={(file) => void downloadFile(file)}
      />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(next) => !next && setToDelete(null)}
        title={`Delete ${toDelete?.name ?? 'file'}?`}
        description={`It's removed from ${label} and from storage for everyone. This can't be undone.`}
        confirmLabel="Delete file"
        loading={remove.isPending}
        onConfirm={() => {
          if (!toDelete) return;
          const name = toDelete.name;
          remove.mutate(toDelete.id, {
            onSuccess: () => {
              toast.success(`${name} deleted`);
              setToDelete(null);
            },
          });
        }}
      />
    </Card>
  );
}

/** Files on a lead, company or contact: drag-and-drop uploads with progress, previews, rename, delete. */
export function FilesPanel({
  parentType,
  parentId,
  label,
}: {
  parentType: RelatedType;
  parentId: string;
  label?: string;
}) {
  return (
    <FilesPanelInner
      key={`${parentType}:${parentId}`}
      parentType={parentType}
      parentId={parentId}
      label={label ?? THIS_RECORD[parentType]}
    />
  );
}
