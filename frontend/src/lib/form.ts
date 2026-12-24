import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { toast } from 'sonner';
import { errorToastId, isApiError } from './api';

/**
 * Maps a VALIDATION_ERROR's `fields` onto react-hook-form errors.
 * Returns true when at least one field error was applied.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  knownFields?: readonly string[],
): boolean {
  if (!isApiError(error) || error.code !== 'VALIDATION_ERROR' || !error.fields) return false;
  let applied = false;
  for (const [field, messages] of Object.entries(error.fields)) {
    const message = messages[0];
    if (!message) continue;
    if (knownFields && !knownFields.includes(field)) continue;
    setError(field as Path<T>, { type: 'server', message });
    applied = true;
  }
  return applied;
}

/** Standard form submit error handling: field errors inline, everything else as a toast. */
export function handleFormError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  knownFields?: readonly string[],
): void {
  if (isApiError(error) && error.status === 402) return; // the upgrade dialog handles it
  if (applyServerErrors(error, setError, knownFields)) return;
  toast.error(error instanceof Error ? error.message : 'Something went wrong', { id: errorToastId(error) });
}
