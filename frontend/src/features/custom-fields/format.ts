import { customFieldText, type CustomFieldShape } from '@rankone/shared';
import { formatCurrency, formatNumber } from '@/lib/utils';
import { formatFieldDate } from './CustomFieldValue';

/**
 * A stored value as readable text: option labels, Yes/No, formatted dates,
 * numbers and amounts. Without a definition (the field was deleted) it falls
 * back to the raw value. Null when empty.
 */
export function customFieldDisplayText(
  def: Pick<CustomFieldShape, 'type' | 'options'> | undefined,
  value: unknown,
  currency = 'USD',
): string | null {
  if (!def) return customFieldText({ type: 'text', options: [] }, value);
  if (value === undefined || value === null || value === '') return null;
  switch (def.type) {
    case 'date':
      return typeof value === 'string' ? formatFieldDate(value) : String(value);
    case 'number':
      return typeof value === 'number' ? formatNumber(value) : String(value);
    case 'currency':
      return typeof value === 'number' ? formatCurrency(value, currency) : String(value);
    case 'multiselect':
      return Array.isArray(value)
        ? value.map((k) => def.options.find((o) => o.key === k)?.label ?? String(k)).join(', ') || null
        : customFieldText(def, value);
    default:
      return customFieldText(def, value);
  }
}
