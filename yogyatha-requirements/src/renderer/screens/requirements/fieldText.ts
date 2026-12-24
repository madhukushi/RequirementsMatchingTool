import { formatPrice, isPriceValue } from '../../../shared/price';
import type { LabelOf } from '../../../shared/summary';
import type { FieldDefinition, Requirement } from '../../../shared/types';
import { strings } from '../../strings';

/** The text of one form field for the list: the saved answer, as a person would read it. Empty when nothing is saved. */
export function fieldText(field: FieldDefinition, r: Requirement, labelOf: LabelOf): string {
  const raw = r.data[field.key];
  if (raw === undefined || raw === null || raw === '') return '';
  const list = field.listKey ?? '';
  switch (field.input) {
    case 'dropdown':
      return typeof raw === 'string' ? labelOf(list, raw) : '';
    case 'chips':
      return Array.isArray(raw)
        ? raw
            .filter((v): v is string => typeof v === 'string')
            .map((v) => labelOf(list, v))
            .join(', ')
        : '';
    case 'priceRange':
      return isPriceValue(raw) ? formatPrice(raw) : typeof raw === 'string' ? raw : '';
    case 'number':
      return typeof raw === 'number' ? raw.toLocaleString('en-IN') : String(raw);
    case 'yesNo':
      return raw === true ? strings.list.yes : '';
    case 'date':
      return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)
        ? new Date(`${raw}T00:00:00`).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : '';
    case 'file':
      return typeof raw === 'object' && raw !== null && typeof (raw as { name?: unknown }).name === 'string'
        ? (raw as { name: string }).name
        : '';
    default:
      return typeof raw === 'string' ? raw : '';
  }
}
