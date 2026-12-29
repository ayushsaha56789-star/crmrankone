import type { FileDTO } from '@rankone/shared';
import * as RadixDialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, ImageOff, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn, formatRelative } from '@/lib/utils';
import { getFileUrl } from './api';
import { formatBytes } from './utils';

function Slide({ file }: { file: FileDTO }) {
  // The list's thumbnail URL is the full image; fetch a fresh link only if it has expired.
  const [thumbFailed, setThumbFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const needsUrl = !file.thumbnailUrl || thumbFailed;
  const fresh = useQuery({
    queryKey: ['files', 'url', file.id, 'inline'],
    queryFn: () => getFileUrl(file.id, 'inline'),
    enabled: needsUrl,
    staleTime: 4 * 60_000,
  });
  const src = needsUrl ? fresh.data?.url : (file.thumbnailUrl ?? undefined);

  if (broken || fresh.isError) {
    return (
      <div className="flex flex-col items-center gap-2 text-sm text-white/70">
        <ImageOff className="size-8" />
        Couldn't load this image
      </div>
    );
  }

  return (
    <>
      {(!loaded || !src) && <Spinner className="absolute size-6 text-white/70" />}
      {src && (
        <motion.img
          key={src}
          src={src}
          alt={file.name}
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: loaded ? 1 : 0, scale: loaded ? 1 : 0.97 }}
          transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (!needsUrl) setThumbFailed(true);
            else setBroken(true);
          }}
          className="max-h-[calc(100dvh-9rem)] max-w-full rounded-lg object-contain shadow-pop select-none"
          draggable={false}
        />
      )}
    </>
  );
}

/** Full-screen image viewer with previous/next between a record's images. */
export function ImageLightbox({
  images,
  index,
  onIndexChange,
  onClose,
  onDownload,
}: {
  images: FileDTO[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onDownload: (file: FileDTO) => void;
}) {
  const open = index !== null && images[index] !== undefined;
  const file = open ? images[index] : undefined;
  const many = images.length > 1;
  const go = (delta: number) => {
    if (index === null || !many) return;
    onIndexChange((index + delta + images.length) % images.length);
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {open && file && (
          <RadixDialog.Portal forceMount>
            <RadixDialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              />
            </RadixDialog.Overlay>
            <RadixDialog.Content
              asChild
              forceMount
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') go(1);
                if (e.key === 'ArrowLeft') go(-1);
              }}
            >
              <motion.div
                className="fixed inset-0 z-50 flex flex-col outline-none"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div className="flex items-center gap-3 px-4 py-3 text-white sm:px-6">
                  <div className="min-w-0 flex-1">
                    <RadixDialog.Title className="truncate text-sm font-medium">
                      {file.name}
                    </RadixDialog.Title>
                    <RadixDialog.Description className="truncate text-xs text-white/60">
                      {formatBytes(file.size)} · {file.uploadedBy?.fullName ?? 'Someone'} ·{' '}
                      {formatRelative(file.createdAt)}
                      {many && ` · ${(index ?? 0) + 1} of ${images.length}`}
                    </RadixDialog.Description>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-white/80 hover:bg-white/10 hover:text-white"
                    leftIcon={<Download className="size-4" />}
                    onClick={() => onDownload(file)}
                  >
                    <span className="hidden sm:inline">Download</span>
                  </Button>
                  <RadixDialog.Close asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Close preview"
                      className="text-white/80 hover:bg-white/10 hover:text-white"
                    >
                      <X className="size-5" />
                    </Button>
                  </RadixDialog.Close>
                </div>

                <div
                  className="relative flex flex-1 items-center justify-center px-4 pb-6 sm:px-16"
                  onClick={(e) => e.target === e.currentTarget && onClose()}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={file.id}
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -12 }}
                      transition={{ duration: 0.16 }}
                      className="relative flex max-h-full items-center justify-center"
                    >
                      <Slide file={file} />
                    </motion.div>
                  </AnimatePresence>

                  {many && (
                    <>
                      {[-1, 1].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          aria-label={delta < 0 ? 'Previous image' : 'Next image'}
                          onClick={() => go(delta)}
                          className={cn(
                            'absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20',
                            delta < 0 ? 'left-2 sm:left-4' : 'right-2 sm:right-4',
                          )}
                        >
                          {delta < 0 ? (
                            <ChevronLeft className="size-5" />
                          ) : (
                            <ChevronRight className="size-5" />
                          )}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </motion.div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}
