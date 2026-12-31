import { DATA_RESOURCE_LABELS, type DataResource } from '@rankone/shared';
import { ChevronDown, FileDown, FileSpreadsheet, FileUp } from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/menu';
import { usePermission } from '@/hooks/usePermission';
import { formatNumber } from '@/lib/utils';
import { exportFilters, useExport } from './export';
import { DATA_PERMISSIONS } from './import-utils';

// The wizard and papaparse download only when someone starts an import.
const loadImportDialog = () => import('./ImportDialog');
const ImportDialog = lazy(loadImportDialog);

export const preloadImportDialog = () => void loadImportDialog();

/** Mounts the lazy wizard on first open and keeps it mounted so it can animate closed. */
function ImportDialogHost({
  resource,
  open,
  onOpenChange,
}: {
  resource: DataResource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <ImportDialog resource={resource} open={open} onOpenChange={onOpenChange} />
    </Suspense>
  );
}

/** "Import & export" menu for a list header. Renders nothing without either permission. */
export function DataMenu({
  resource,
  filters,
  total,
}: {
  resource: DataResource;
  /** The list's current query; paging is dropped, everything else is exported as filtered. */
  filters: object;
  /** Matching records, when known (labels the export and disables it at 0). */
  total?: number;
}) {
  const permissions = DATA_PERMISSIONS[resource];
  const canImport = usePermission(permissions.import);
  const canExport = usePermission(permissions.export);
  const [importOpen, setImportOpen] = useState(false);
  const exporter = useExport(resource);
  const plural = DATA_RESOURCE_LABELS[resource].plural;
  if (!canImport && !canExport) return null;

  const exportLabel =
    total === undefined
      ? `Export ${plural}`
      : `Export ${formatNumber(total)} ${total === 1 ? DATA_RESOURCE_LABELS[resource].singular : plural}`;

  return (
    <>
      <Menu onOpenChange={(open) => open && canImport && preloadImportDialog()}>
        <MenuTrigger asChild>
          <Button
            variant="secondary"
            leftIcon={<FileSpreadsheet className="size-4" />}
            rightIcon={<ChevronDown className="size-3.5 opacity-60" />}
            loading={exporter.isPending}
            aria-label="Import and export"
          >
            <span className="hidden md:inline">Import & export</span>
          </Button>
        </MenuTrigger>
        <MenuContent className="w-60">
          <MenuLabel>Spreadsheets</MenuLabel>
          {canImport && (
            <MenuItem onSelect={() => setImportOpen(true)}>
              <FileUp />
              <span className="flex-1 truncate">Import {plural}…</span>
              <span className="text-[11px] text-fg-subtle">CSV, Excel</span>
            </MenuItem>
          )}
          {canExport && (
            <MenuItem
              disabled={total === 0 || exporter.isPending}
              onSelect={() => exporter.mutate(exportFilters(filters))}
            >
              <FileDown />
              <span className="flex-1 truncate">{exportLabel}</span>
              <span className="text-[11px] text-fg-subtle">CSV</span>
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {canImport && <ImportDialogHost resource={resource} open={importOpen} onOpenChange={setImportOpen} />}
    </>
  );
}

/** A button that opens the import wizard (e.g. in an empty list). Hidden without the permission. */
export function ImportButton({
  resource,
  children,
  ...props
}: { resource: DataResource; children?: ReactNode } & Omit<ButtonProps, 'onClick'>) {
  const canImport = usePermission(DATA_PERMISSIONS[resource].import);
  const [open, setOpen] = useState(false);
  if (!canImport) return null;
  return (
    <>
      <Button
        variant="secondary"
        leftIcon={<FileUp className="size-4" />}
        onMouseEnter={preloadImportDialog}
        onFocus={preloadImportDialog}
        onClick={() => setOpen(true)}
        {...props}
      >
        {children ?? 'Import a spreadsheet'}
      </Button>
      <ImportDialogHost resource={resource} open={open} onOpenChange={setOpen} />
    </>
  );
}
