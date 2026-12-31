import {
  DATA_RESOURCE_LABELS,
  IMPORT_MATCH_LABEL,
  IMPORT_MAX_FILE_BYTES,
  IMPORT_MAX_ROWS,
  type ImportResource,
  type ImportDuplicateMode,
  type ImportRequestInput,
  type ImportResult,
  type ImportRowIssue,
} from '@rankone/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { NativeSelect } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { useCustomFieldList } from '@/features/custom-fields/api';
import { TagInput } from '@/features/leads/TagInput';
import { useOwnerOptions } from '@/features/settings/api';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { saveBlob } from '@/lib/download';
import { cn, formatNumber } from '@/lib/utils';
import { IMPORT_ACCEPT, readImportFile } from './import-file';
import {
  assignField,
  autoMap,
  buildRows,
  columnName,
  customImportFields,
  fieldLabel,
  findOversizedCell,
  IMPORT_INVALIDATES,
  IMPORT_MAX_CELL,
  importFields,
  missingRequired,
  requiredCustomFields,
  sampleValues,
  templateCsv,
  templateFilename,
  templateXlsx,
  type ColumnMapping,
  type ImportCustomField,
} from './import-utils';
import { ImportFileError, type ImportSheet, type ImportSource, type ParsedTable } from './spreadsheet';

type Step = 'upload' | 'map' | 'options' | 'review' | 'done';
const STEPS: { key: Exclude<Step, 'done'>; label: string }[] = [
  { key: 'upload', label: 'Upload' },
  { key: 'map', label: 'Map columns' },
  { key: 'options', label: 'Options' },
  { key: 'review', label: 'Review' },
];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface ImportDialogProps {
  resource: ImportResource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Import wizard (CSV or Excel): upload → map columns → options → dry run → import. */
export default function ImportDialog({ resource, open, onOpenChange }: ImportDialogProps) {
  const [busy, setBusy] = useState(false);
  const plural = DATA_RESOURCE_LABELS[resource].plural;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // A running import can't be cancelled half way; keep the dialog until it answers.
        if (!next && busy) return;
        onOpenChange(next);
      }}
      title={`Import ${plural}`}
      description={`Bring ${plural} in from a CSV or Excel file. Nothing is saved until the last step.`}
      className="sm:max-w-3xl"
    >
      <ImportWizard resource={resource} onBusyChange={setBusy} onClose={() => onOpenChange(false)} />
    </Dialog>
  );
}

function ImportWizard({
  resource,
  onBusyChange,
  onClose,
}: {
  resource: ImportResource;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const labels = DATA_RESOURCE_LABELS[resource];
  const customFields = useCustomFieldList(resource);
  const [step, setStep] = useState<Step>('upload');
  const [direction, setDirection] = useState(1);
  const [fileName, setFileName] = useState('');
  const [source, setSource] = useState<ImportSource | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const csv = source?.sheets[sheetIndex]?.table ?? null;
  const [mapping, setMapping] = useState<ColumnMapping>([]);
  const [duplicates, setDuplicates] = useState<ImportDuplicateMode>('skip');
  const [owner, setOwner] = useState(''); // '' = me (the API default), 'unassigned', or a member id
  const [tags, setTags] = useState<string[]>([]);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(() => (csv ? buildRows(csv.rows, csv.headers, mapping) : []), [csv, mapping]);

  const run = useMutation({
    mutationFn: (body: ImportRequestInput) => api.post<ImportResult>(`/imports/${resource}`, body),
    // Errors show inside the wizard; 402s still open the upgrade dialog (global handler).
    onError: () => undefined,
  });

  const go = (next: Step) => {
    const order: Step[] = ['upload', 'map', 'options', 'review', 'done'];
    setDirection(order.indexOf(next) >= order.indexOf(step) ? 1 : -1);
    setError(null);
    setStep(next);
  };

  const describeError = (err: unknown): string => {
    if (isApiError(err)) {
      const first = err.fields ? Object.values(err.fields)[0]?.[0] : undefined;
      return first && first !== err.message ? `${err.message}: ${first}` : err.message;
    }
    return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
  };

  const body = (dryRun: boolean): ImportRequestInput => ({
    rows,
    duplicates,
    dryRun,
    ...(owner === 'unassigned' ? { ownerId: null } : owner ? { ownerId: owner } : {}),
    ...(tags.length ? { tags } : {}),
  });

  const check = async () => {
    const oversized = findOversizedCell(rows);
    if (oversized) {
      setError(
        `Row ${oversized.row + 1} has a ${fieldLabel(resource, oversized.field, customFields)} longer than ${formatNumber(IMPORT_MAX_CELL)} characters. Shorten it and upload the file again.`,
      );
      return;
    }
    setError(null);
    try {
      setPreview(await run.mutateAsync(body(true)));
      go('review');
    } catch (err) {
      setError(describeError(err));
    }
  };

  const commit = async () => {
    setError(null);
    onBusyChange(true);
    try {
      const res = await run.mutateAsync(body(false));
      setResult(res);
      for (const queryKey of IMPORT_INVALIDATES) void qc.invalidateQueries({ queryKey: [...queryKey] });
      go('done');
    } catch (err) {
      setError(describeError(err));
    } finally {
      onBusyChange(false);
    }
  };

  const reset = () => {
    setSource(null);
    setFileName('');
    setMapping([]);
    setPreview(null);
    go('upload');
  };

  const missing = missingRequired(resource, mapping);
  const willWrite = preview ? preview.created + preview.updated : 0;

  let content: ReactNode;
  let footer: ReactNode;
  switch (step) {
    case 'upload':
      content = (
        <UploadStep
          resource={resource}
          customFields={customFields}
          onParsed={(file, parsed) => {
            const table = parsed.sheets[parsed.sheet]?.table;
            if (!table) return;
            setFileName(file.name);
            setSource(parsed);
            setSheetIndex(parsed.sheet);
            setMapping(autoMap(resource, table.headers, customFields));
            setPreview(null);
            go('map');
          }}
        />
      );
      break;
    case 'map':
      content = csv && (
        <MapStep
          resource={resource}
          customFields={customFields}
          fileName={fileName}
          csv={csv}
          sheets={source?.kind === 'xlsx' ? source.sheets : []}
          sheetIndex={sheetIndex}
          onSheetChange={(index) => {
            const table = source?.sheets[index]?.table;
            if (!table) return;
            setSheetIndex(index);
            setMapping(autoMap(resource, table.headers, customFields));
            setPreview(null);
          }}
          mapping={mapping}
          missing={missing}
          onChange={(next) => {
            setMapping(next);
            setPreview(null);
          }}
          onChangeFile={reset}
        />
      );
      footer = (
        <>
          <Button variant="ghost" leftIcon={<ArrowLeft className="size-4" />} onClick={reset}>
            Back
          </Button>
          <Button disabled={missing.length > 0} onClick={() => go('options')}>
            Continue
          </Button>
        </>
      );
      break;
    case 'options':
      content = (
        <OptionsStep
          resource={resource}
          duplicates={duplicates}
          onDuplicates={(mode) => {
            setDuplicates(mode);
            setPreview(null);
          }}
          owner={owner}
          onOwner={setOwner}
          tags={tags}
          onTags={setTags}
        />
      );
      footer = (
        <>
          <Button variant="ghost" leftIcon={<ArrowLeft className="size-4" />} onClick={() => go('map')}>
            Back
          </Button>
          <Button loading={run.isPending} onClick={() => void check()}>
            Check {formatNumber(rows.length)} {rows.length === 1 ? 'row' : 'rows'}
          </Button>
        </>
      );
      break;
    case 'review':
      content = preview && (
        <ReviewStep resource={resource} customFields={customFields} result={preview} rows={rows} />
      );
      footer = (
        <>
          <Button
            variant="ghost"
            leftIcon={<ArrowLeft className="size-4" />}
            disabled={run.isPending}
            onClick={() => go('options')}
          >
            Back
          </Button>
          <Button loading={run.isPending} disabled={willWrite === 0} onClick={() => void commit()}>
            {willWrite === 0
              ? 'Nothing to import'
              : `Import ${formatNumber(willWrite)} ${willWrite === 1 ? labels.singular : labels.plural}`}
          </Button>
        </>
      );
      break;
    case 'done':
      content = result && (
        <DoneStep resource={resource} customFields={customFields} result={result} rows={rows} />
      );
      footer = (
        <Button className="ml-auto" onClick={onClose}>
          Done
        </Button>
      );
      break;
  }

  return (
    <div className="flex min-h-[22rem] flex-col">
      <Stepper step={step} />
      <div className="relative flex-1">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={step}
            custom={direction}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: 24 * d }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: -24 * d }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            {content}
          </motion.div>
        </AnimatePresence>
      </div>
      <AnimatePresence initial={false}>
        {error && (
          <motion.div
            key="error"
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13px] text-danger">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {footer && (
        <div className="sticky bottom-0 z-10 -mx-5 mt-5 -mb-4 flex items-center justify-between gap-2 border-t border-border bg-surface/95 px-5 py-3 backdrop-blur">
          {footer}
        </div>
      )}
    </div>
  );
}

/* ---------- Stepper ---------- */

function Stepper({ step }: { step: Step }) {
  const index = step === 'done' ? STEPS.length : STEPS.findIndex((s) => s.key === step);
  const current = STEPS[Math.min(index, STEPS.length - 1)]!;
  return (
    <div className="mb-5">
      <ol className="hidden items-center gap-2 sm:flex" aria-label="Import steps">
        {STEPS.map((s, i) => {
          const done = i < index;
          const active = i === index;
          return (
            <li key={s.key} className="flex flex-1 items-center gap-2 last:flex-none">
              <span
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors duration-300',
                  done && 'bg-primary text-primary-fg',
                  active && 'bg-primary-soft text-primary ring-1 ring-primary/40',
                  !done && !active && 'bg-surface-2 text-fg-subtle',
                )}
              >
                {done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span
                className={cn(
                  'text-[13px] font-medium whitespace-nowrap',
                  active ? 'text-fg' : done ? 'text-fg-muted' : 'text-fg-subtle',
                )}
              >
                {s.label}
              </span>
              {i < STEPS.length - 1 && (
                <span className="relative h-px flex-1 overflow-hidden bg-border">
                  <motion.span
                    className="absolute inset-0 origin-left bg-primary"
                    initial={false}
                    animate={{ scaleX: done ? 1 : 0 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex items-center justify-between sm:hidden">
        <span className="text-[13px] font-medium text-fg">
          {step === 'done' ? 'Finished' : current.label}
        </span>
        <span className="text-xs text-fg-subtle tabular">
          {step === 'done' ? 'Done' : `Step ${index + 1} of ${STEPS.length}`}
        </span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-2 sm:hidden">
        <motion.div
          className="h-full rounded-full bg-primary"
          initial={false}
          animate={{ width: `${(Math.min(index + 1, STEPS.length) / STEPS.length) * 100}%` }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
    </div>
  );
}

/* ---------- Step 1: upload ---------- */

function UploadStep({
  resource,
  customFields,
  onParsed,
}: {
  resource: ImportResource;
  customFields: readonly ImportCustomField[];
  onParsed: (file: File, source: ImportSource) => void;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const plural = DATA_RESOURCE_LABELS[resource].plural;

  const take = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setReading(true);
    try {
      onParsed(file, await readImportFile(file));
    } catch (err) {
      setError(
        err instanceof ImportFileError
          ? err.message
          : "We couldn't read that file. Is it a CSV or an Excel workbook (.xlsx)?",
      );
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void take(e.dataTransfer.files[0]);
  };

  return (
    <div>
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
        className={cn(
          'relative flex flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors duration-200',
          dragging ? 'border-primary bg-primary-soft/60' : 'border-border-strong bg-surface-2/40',
          error && !dragging && 'border-danger/50',
        )}
      >
        <motion.div
          animate={dragging && !reduced ? { y: -6, scale: 1.06 } : { y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 400, damping: 22 }}
          className="relative mb-4"
        >
          <div className="absolute inset-0 -z-10 scale-150 rounded-full bg-primary/15 blur-2xl" aria-hidden />
          <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-surface text-primary shadow-lift">
            <CloudUpload className="size-5" />
          </div>
        </motion.div>
        <p className="text-[15px] font-semibold tracking-tight">
          {dragging ? 'Drop it here' : `Drop a CSV or Excel file of ${plural} here`}
        </p>
        <p className="mt-1 text-sm text-fg-muted">
          or{' '}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            choose a file
          </button>
        </p>
        <p className="mt-3 text-xs text-fg-subtle">
          .csv or .xlsx · first row with column names · up to {formatNumber(IMPORT_MAX_ROWS)} rows ·{' '}
          {Math.round(IMPORT_MAX_FILE_BYTES / (1024 * 1024))} MB
        </p>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={IMPORT_ACCEPT}
          className="sr-only"
          aria-label="Choose a CSV or Excel file"
          onChange={(e) => void take(e.target.files?.[0])}
        />
        <AnimatePresence>
          {reading && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 flex items-center justify-center bg-surface/70 text-sm font-medium text-fg-muted backdrop-blur-[2px]"
            >
              Reading file…
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-3 flex items-start gap-2 text-[13px] text-danger"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {error}
          </motion.p>
        )}
      </AnimatePresence>
      <div className="mt-4 flex flex-col gap-3 rounded-xl border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <FileSpreadsheet className="size-5 shrink-0 text-fg-subtle" />
          <p className="text-[13px] text-fg-muted">
            Starting from scratch? Use our template: its columns map automatically.
          </p>
        </div>
        <Menu>
          <MenuTrigger asChild>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="size-3.5" />}
              rightIcon={<ChevronDown className="size-3.5 opacity-60" />}
            >
              Download template
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem
              onSelect={() =>
                saveBlob(
                  new Blob([templateXlsx(resource, customFields) as BlobPart], {
                    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  }),
                  templateFilename(resource, 'xlsx'),
                )
              }
            >
              <FileSpreadsheet />
              Excel workbook (.xlsx)
            </MenuItem>
            <MenuItem
              onSelect={() =>
                saveBlob(
                  new Blob([`\uFEFF${templateCsv(resource, customFields)}`], {
                    type: 'text/csv;charset=utf-8',
                  }),
                  templateFilename(resource),
                )
              }
            >
              <FileText />
              CSV file (.csv)
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
}

/* ---------- Step 2: map columns ---------- */

const sheetSummary = (sheet: ImportSheet) => {
  if (sheet.table)
    return `${formatNumber(sheet.table.rows.length)} ${sheet.table.rows.length === 1 ? 'row' : 'rows'}`;
  return sheet.error?.includes('empty') ? 'empty' : "can't import";
};

function MapStep({
  resource,
  customFields,
  fileName,
  csv,
  sheets,
  sheetIndex,
  onSheetChange,
  mapping,
  missing,
  onChange,
  onChangeFile,
}: {
  resource: ImportResource;
  customFields: readonly ImportCustomField[];
  fileName: string;
  csv: ParsedTable;
  /** The workbook's sheets (empty for a CSV). */
  sheets: readonly ImportSheet[];
  sheetIndex: number;
  onSheetChange: (index: number) => void;
  mapping: ColumnMapping;
  missing: string[];
  onChange: (mapping: ColumnMapping) => void;
  onChangeFile: () => void;
}) {
  const sheetId = useId();
  const fields = importFields(resource);
  const custom = useMemo(() => customImportFields(resource, customFields), [resource, customFields]);
  const mappedCount = mapping.filter(Boolean).length;
  const required = useMemo(() => missingRequired(resource, []), [resource]);
  const requiredCustom = requiredCustomFields(resource, mapping, customFields);
  const customMissing = requiredCustom.filter((f) => !f.mapped).map((f) => f.label);
  const { plural } = DATA_RESOURCE_LABELS[resource];
  const option = (key: string, label: string, column: number) => {
    const elsewhere = mapping.some((k, j) => k === key && j !== column);
    return (
      <option key={key} value={key}>
        {label}
        {elsewhere ? ' (move here)' : ''}
      </option>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-2/40 px-3.5 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-success-soft text-success">
          <FileSpreadsheet className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium">{fileName}</p>
          <p className="truncate text-xs text-fg-subtle tabular">
            {sheets.length === 1 && <>{sheets[0]!.name} · </>}
            {formatNumber(csv.rows.length)} {csv.rows.length === 1 ? 'row' : 'rows'} · {csv.headers.length}{' '}
            {csv.headers.length === 1 ? 'column' : 'columns'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<RefreshCw className="size-3.5" />}
          onClick={onChangeFile}
        >
          <span className="hidden sm:inline">Change file</span>
          <span className="sm:hidden">Change</span>
        </Button>
      </div>

      {sheets.length > 1 && (
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <label htmlFor={sheetId} className="text-[13px] font-medium">
            Sheet
          </label>
          <NativeSelect
            id={sheetId}
            value={sheetIndex}
            onChange={(e) => onSheetChange(Number(e.target.value))}
            className="sm:w-72"
          >
            {sheets.map((sheet, i) => (
              <option key={`${sheet.name}-${i}`} value={i} disabled={!sheet.table}>
                {sheet.name} ({sheetSummary(sheet)})
              </option>
            ))}
          </NativeSelect>
          <p className="text-xs text-fg-subtle">
            This workbook has {sheets.length} sheets. Import one at a time.
          </p>
        </div>
      )}

      {csv.warnings.map((w) => (
        <Callout key={w} tone="warning">
          {w}
        </Callout>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        {[
          ...required.map((group) => ({ id: group, label: group, met: !missing.includes(group) })),
          ...requiredCustom.map((f) => ({ id: f.key, label: f.label, met: f.mapped })),
        ].map(({ id, label: group, met }) => {
          return (
            <span
              key={id}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-200',
                met
                  ? 'border-transparent bg-success-soft text-success'
                  : 'border-dashed border-border-strong text-fg-muted',
              )}
            >
              {met ? <CircleCheck className="size-3.5" /> : <CircleDashed className="size-3.5" />}
              {group}
              <span className="sr-only">{met ? '(mapped)' : '(required)'}</span>
            </span>
          );
        })}
        <span className="ml-auto text-xs text-fg-subtle tabular">
          {mappedCount} of {csv.headers.length} columns will be imported
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_13rem] gap-3 border-b border-border bg-surface-2/50 px-3.5 py-2 text-[11px] font-medium text-fg-subtle sm:grid">
          <span>Column in your file</span>
          <span>Sample values</span>
          <span>Import as</span>
        </div>
        <ul className="divide-y divide-border">
          {csv.headers.map((header, i) => {
            const key = mapping[i] ?? null;
            const field = key
              ? (fields.find((f) => f.key === key) ?? custom.find((f) => f.key === key))
              : undefined;
            const samples = sampleValues(csv.rows, header);
            return (
              <li
                key={`${header}-${i}`}
                className="grid gap-2 px-3.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_13rem] sm:items-center sm:gap-3"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <motion.span
                    initial={false}
                    animate={{ scale: key ? 1 : 0.6, opacity: key ? 1 : 0.35 }}
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full',
                      key ? 'bg-primary text-primary-fg' : 'bg-surface-3',
                    )}
                    aria-hidden
                  >
                    {key && <Check className="size-2.5" />}
                  </motion.span>
                  <span className={cn('truncate text-[13px] font-medium', !key && 'text-fg-muted')}>
                    {columnName(header, i)}
                  </span>
                </div>
                <p
                  className={cn(
                    'truncate pl-6 text-xs sm:pl-0',
                    samples.length ? 'text-fg-subtle' : 'text-fg-subtle/60 italic',
                  )}
                  title={samples.join(' · ')}
                >
                  {samples.length ? samples.join(' · ') : 'Empty column'}
                </p>
                <div className="pl-6 sm:pl-0">
                  <NativeSelect
                    aria-label={`Import ${columnName(header, i)} as`}
                    value={key ?? ''}
                    onChange={(e) => onChange(assignField(mapping, i, e.target.value || null))}
                    className={cn('h-8 text-[13px]', !key && 'text-fg-muted')}
                  >
                    <option value="">Don't import</option>
                    {custom.length > 0 ? (
                      <>
                        <optgroup label="Standard fields">
                          {fields.map((f) => option(f.key, f.label, i))}
                        </optgroup>
                        <optgroup label="Custom fields">
                          {custom.map((f) =>
                            option(f.key, f.required ? `${f.label} (required)` : f.label, i),
                          )}
                        </optgroup>
                      </>
                    ) : (
                      fields.map((f) => option(f.key, f.label, i))
                    )}
                  </NativeSelect>
                  {field?.hint && <p className="mt-1 text-[11px] text-fg-subtle">{field.hint}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <AnimatePresence initial={false}>
        {missing.length > 0 && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="text-xs text-fg-muted"
          >
            Map a column to <span className="font-medium text-fg">{missing.join(', ')}</span> to continue.
          </motion.p>
        )}
        {missing.length === 0 && customMissing.length > 0 && (
          <motion.p
            key="custom-required"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="text-xs text-fg-muted"
          >
            New {plural} need <span className="font-medium text-fg">{customMissing.join(', ')}</span>. Without
            a column for {customMissing.length === 1 ? 'it' : 'them'}, only existing {plural} can be updated.
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- Step 3: options ---------- */

function OptionsStep({
  resource,
  duplicates,
  onDuplicates,
  owner,
  onOwner,
  tags,
  onTags,
}: {
  resource: ImportResource;
  duplicates: ImportDuplicateMode;
  onDuplicates: (mode: ImportDuplicateMode) => void;
  owner: string;
  onOwner: (owner: string) => void;
  tags: string[];
  onTags: (tags: string[]) => void;
}) {
  const { singular, plural } = DATA_RESOURCE_LABELS[resource];
  const owners = useOwnerOptions();
  const meId = useAuth((s) => s.me?.user.id);
  const me = owners.find((o) => o.id === meId);
  const options: { mode: ImportDuplicateMode; title: string; description: string }[] = [
    {
      mode: 'skip',
      title: 'Skip them',
      description: `Existing ${plural} stay exactly as they are.`,
    },
    {
      mode: 'update',
      title: 'Update them',
      description: `Fill in the mapped columns on existing ${plural} you can edit.`,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="text-[13px] font-medium text-fg">{capitalize(plural)} that already exist</legend>
        <p className="mt-0.5 text-xs text-fg-subtle">
          Rows are matched to existing {plural} by {IMPORT_MATCH_LABEL[resource]}, and to earlier rows in this
          file.
        </p>
        <div role="radiogroup" className="mt-3 grid gap-2 sm:grid-cols-2">
          {options.map((o) => {
            const selected = duplicates === o.mode;
            return (
              <button
                key={o.mode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onDuplicates(o.mode)}
                className={cn(
                  'relative flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-[border-color,background-color,box-shadow] duration-150',
                  selected
                    ? 'border-primary bg-primary-soft/50 ring-4 ring-primary/10'
                    : 'border-border hover:border-border-strong hover:bg-surface-2/50',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                    selected ? 'border-primary' : 'border-border-strong',
                  )}
                >
                  <motion.span
                    initial={false}
                    animate={{ scale: selected ? 1 : 0 }}
                    transition={{ type: 'spring', stiffness: 600, damping: 30 }}
                    className="size-2 rounded-full bg-primary"
                  />
                </span>
                <span>
                  <span className="block text-[13px] font-medium text-fg">{o.title}</span>
                  <span className="mt-0.5 block text-xs text-fg-muted">{o.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {owners.length > 1 && (
        <Field
          label={`Owner of new ${plural}`}
          htmlFor="import-owner"
          hint="Updated records keep their current owner."
        >
          <NativeSelect id="import-owner" value={owner} onChange={(e) => onOwner(e.target.value)}>
            <option value="">{me ? `Me (${me.fullName})` : 'Me'}</option>
            {owners
              .filter((o) => o.id !== meId)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.fullName}
                </option>
              ))}
            <option value="unassigned">Unassigned</option>
          </NativeSelect>
        </Field>
      )}

      <Field
        label={`Tags for every imported ${singular}`}
        htmlFor="import-tags"
        optional
        hint="Handy for finding this batch later, e.g. “webinar-dec”."
      >
        <TagInput id="import-tags" value={tags} onChange={onTags} />
      </Field>
    </div>
  );
}

/* ---------- Step 4 / 5: results ---------- */

const SUMMARY = [
  { key: 'created', dry: 'New', done: 'Created', tone: 'text-success', dot: 'bg-success' },
  { key: 'updated', dry: 'Updated', done: 'Updated', tone: 'text-primary', dot: 'bg-primary' },
  { key: 'skipped', dry: 'Skipped', done: 'Skipped', tone: 'text-fg-muted', dot: 'bg-fg-subtle' },
  { key: 'failed', dry: 'Errors', done: 'Failed', tone: 'text-danger', dot: 'bg-danger' },
] as const;

function Summary({ result }: { result: ImportResult }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {SUMMARY.map((s, i) => (
        <motion.div
          key={s.key}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.05, duration: 0.25 }}
          className="rounded-xl border border-border bg-surface px-3.5 py-3"
        >
          <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
            <span className={cn('size-1.5 rounded-full', s.dot)} aria-hidden />
            {result.dryRun ? s.dry : s.done}
          </p>
          <AnimatedNumber
            value={result[s.key]}
            className={cn(
              'mt-1 block font-mono text-2xl font-semibold tracking-tight tabular',
              result[s.key] > 0 ? s.tone : 'text-fg-subtle',
            )}
          />
        </motion.div>
      ))}
    </div>
  );
}

function Callout({ tone, children }: { tone: 'warning' | 'danger'; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[13px]',
        tone === 'warning'
          ? 'border-warning/30 bg-warning-soft text-warning'
          : 'border-danger/30 bg-danger-soft text-danger',
      )}
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span className="text-fg">{children}</span>
    </div>
  );
}

function IssuesTable({
  resource,
  customFields,
  issues,
  rows,
}: {
  resource: ImportResource;
  customFields: readonly ImportCustomField[];
  issues: ImportRowIssue[];
  rows: Record<string, string>[];
}) {
  if (!issues.length) return null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h4 className="flex items-center gap-1.5 text-[13px] font-semibold">
          Rows that need attention
          <span className="rounded-full bg-danger-soft px-1.5 text-[11px] leading-[18px] font-medium text-danger tabular">
            {issues.length}
          </span>
        </h4>
        <span className="text-xs text-fg-subtle">Row numbers match your spreadsheet (headers are row 1)</span>
      </div>
      <div className="max-h-[17.5rem] overflow-auto rounded-xl border border-border">
        <table className="w-full table-fixed text-left text-[13px]">
          <thead className="sticky top-0 bg-surface-2 text-[11px] font-medium text-fg-subtle">
            <tr>
              <th className="w-12 px-3 py-2 font-medium sm:w-16">Row</th>
              <th className="w-24 px-3 py-2 font-medium sm:w-36">Column</th>
              <th className="px-3 py-2 font-medium">Problem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {issues.map((issue, i) => {
              const value = issue.field ? rows[issue.row - 1]?.[issue.field] : undefined;
              return (
                <tr key={`${issue.row}-${issue.field ?? ''}-${i}`} className="align-top">
                  <td className="px-3 py-2 font-mono text-xs text-fg-muted tabular">{issue.row + 1}</td>
                  <td className="px-3 py-2 text-fg-muted">
                    {fieldLabel(resource, issue.field, customFields)}
                  </td>
                  <td className="px-3 py-2">
                    <span className="break-words text-fg">{issue.message}</span>
                    {value && (
                      <span className="mt-0.5 block truncate font-mono text-[11px] text-fg-subtle">
                        “{value}”
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {issues.length >= 200 && <p className="mt-2 text-xs text-fg-subtle">Showing the first 200 problems.</p>}
    </div>
  );
}

function ReviewStep({
  resource,
  customFields,
  result,
  rows,
}: {
  resource: ImportResource;
  customFields: readonly ImportCustomField[];
  result: ImportResult;
  rows: Record<string, string>[];
}) {
  const { singular, plural } = DATA_RESOURCE_LABELS[resource];
  const writes = result.created + result.updated;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-fg-muted">
        We checked all {formatNumber(result.total)} rows. Nothing has been saved yet.
      </p>
      <Summary result={result} />
      {result.warnings.map((w) => (
        <Callout key={w} tone="warning">
          {w}
        </Callout>
      ))}
      {writes === 0 && (
        <Callout tone="danger">
          No row would create or update a {singular}. Fix the problems below in your file, or change the
          options, and check again.
        </Callout>
      )}
      <IssuesTable resource={resource} customFields={customFields} issues={result.issues} rows={rows} />
      {writes > 0 && result.issues.length > 0 && (
        <p className="text-xs text-fg-subtle">
          Rows with problems are left out; the other {plural} import normally.
        </p>
      )}
    </div>
  );
}

function DoneStep({
  resource,
  customFields,
  result,
  rows,
}: {
  resource: ImportResource;
  customFields: readonly ImportCustomField[];
  result: ImportResult;
  rows: Record<string, string>[];
}) {
  const { singular, plural } = DATA_RESOURCE_LABELS[resource];
  const reduced = useReducedMotion();
  const written = result.created + result.updated;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center pt-2 text-center">
        <div className="relative mb-4">
          <div className="absolute inset-0 -z-10 scale-150 rounded-full bg-success/20 blur-2xl" aria-hidden />
          <motion.div
            initial={reduced ? false : { scale: 0.4, rotate: -20, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 18 }}
            className="flex size-14 items-center justify-center rounded-full bg-success text-white shadow-lift"
          >
            <Check className="size-7" strokeWidth={2.5} />
          </motion.div>
        </div>
        <h3 className="text-lg font-semibold tracking-tight">Import complete</h3>
        <p className="mt-1 text-sm text-fg-muted">
          {formatNumber(written)} {written === 1 ? singular : plural} saved
          {result.skipped > 0 && `, ${formatNumber(result.skipped)} skipped`}
          {result.failed > 0 && `, ${formatNumber(result.failed)} failed`}.
        </p>
      </div>
      <Summary result={result} />
      {result.warnings.map((w) => (
        <Callout key={w} tone="warning">
          {w}
        </Callout>
      ))}
      <IssuesTable resource={resource} customFields={customFields} issues={result.issues} rows={rows} />
    </div>
  );
}
