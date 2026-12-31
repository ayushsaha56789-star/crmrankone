import { DEAL_REASON_MAX_LENGTH, type DealDTO } from '@rankone/shared';
import { Trophy, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { isApiError } from '@/lib/api';
import { cn, formatCurrency } from '@/lib/utils';
import { useCurrency } from '@/features/leads/hooks';
import { useUpdateDeal } from './api';
import { celebrate } from './celebrate';
import { useDealSettings } from './meta';

export type DealOutcome = 'won' | 'lost';

const OTHER = '__other__';

/**
 * Marks a deal won or lost, with the reason (from the workspace's list or
 * typed in) and an optional note. Losing needs a reason when the workspace
 * asks for one.
 */
export function CloseDealDialog({
  deal,
  outcome,
  onOpenChange,
  onClosed,
}: {
  deal: DealDTO | null;
  outcome: DealOutcome | null;
  onOpenChange: (open: boolean) => void;
  onClosed?: (deal: DealDTO) => void;
}) {
  const open = deal !== null && outcome !== null;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={outcome === 'won' ? 'Mark as won' : 'Mark as lost'}
      description={deal ? deal.title : undefined}
    >
      {deal && outcome && (
        <CloseDealForm
          key={`${deal.id}:${outcome}`}
          deal={deal}
          outcome={outcome}
          onCancel={() => onOpenChange(false)}
          onClosed={(updated) => {
            onOpenChange(false);
            onClosed?.(updated);
          }}
        />
      )}
    </Dialog>
  );
}

function CloseDealForm({
  deal,
  outcome,
  onCancel,
  onClosed,
}: {
  deal: DealDTO;
  outcome: DealOutcome;
  onCancel: () => void;
  onClosed: (deal: DealDTO) => void;
}) {
  const settings = useDealSettings();
  const currency = useCurrency();
  const update = useUpdateDeal();
  const reasons = outcome === 'won' ? settings.wonReasons : settings.lostReasons;
  const required = outcome === 'lost' && settings.requireLostReason;
  const [choice, setChoice] = useState<string>('');
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reason = (choice === OTHER ? custom : choice).trim();

  const submit = () => {
    if (required && !reason) {
      setError('Pick a reason so the team can learn from it');
      return;
    }
    update.mutate(
      {
        id: deal.id,
        body: {
          status: outcome,
          [outcome === 'won' ? 'wonReason' : 'lostReason']: reason || null,
          closeNote: note.trim() || null,
        },
      },
      {
        onSuccess: (updated) => {
          if (outcome === 'won') {
            celebrate();
            toast.success(`${updated.title} won — ${formatCurrency(updated.value, currency)}`);
          } else {
            toast(`${updated.title} marked as lost`);
          }
          onClosed(updated);
        },
        onError: (err) => {
          const fields = isApiError(err) ? err.fields : undefined;
          const message = (fields?.lostReason ?? fields?.wonReason ?? fields?.closeNote)?.[0];
          if (message) setError(message);
          else toast.error(err.message);
        },
      },
    );
  };

  const Icon = outcome === 'won' ? Trophy : XCircle;

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-fg">
          {outcome === 'won' ? 'Why did they buy?' : 'Why was it lost?'}
          {!required && <span className="ml-1 font-normal text-fg-subtle">(optional)</span>}
        </legend>
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {[...reasons, OTHER].map((r) => {
            const selected = choice === r;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setChoice(selected ? '' : r);
                  setError(null);
                }}
                className={cn(
                  'inline-flex h-8 items-center rounded-full border px-3 text-[13px] transition-colors',
                  selected
                    ? outcome === 'won'
                      ? 'border-success/50 bg-success-soft text-success'
                      : 'border-danger/50 bg-danger-soft text-danger'
                    : 'border-border text-fg-muted hover:border-border-strong hover:text-fg',
                )}
              >
                {r === OTHER ? 'Something else…' : r}
              </button>
            );
          })}
        </div>
        {choice === OTHER && (
          <Input
            className="mt-3"
            autoFocus
            maxLength={DEAL_REASON_MAX_LENGTH}
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setError(null);
            }}
            placeholder="Describe it in a few words"
            aria-label="Reason"
          />
        )}
        {error && (
          <p role="alert" className="mt-2 text-xs text-danger">
            {error}
          </p>
        )}
      </fieldset>
      <Field label="Note" htmlFor="close-note" optional>
        <Textarea
          id="close-note"
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={outcome === 'won' ? 'What made the difference?' : 'Anything to try next time?'}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={update.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={outcome === 'won' ? 'primary' : 'danger'}
          loading={update.isPending}
          leftIcon={<Icon className="size-4" />}
        >
          {outcome === 'won' ? 'Mark as won' : 'Mark as lost'}
        </Button>
      </div>
    </form>
  );
}
