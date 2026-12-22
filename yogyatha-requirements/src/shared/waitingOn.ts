import type { ListOptionRecord, WaitingOn } from './types';
import { normaliseText } from './matching';

const valid: readonly WaitingOn[] = ['team', 'customer', 'md', 'none'];

/**
 * Who must act next when a requirement moves to a stage (docs/07 section C).
 * An admin can set `meta.waitingOn` on a stage. Otherwise the default stage values and words in the label decide.
 */
export function waitingOnForStage(
  stage: Pick<ListOptionRecord, 'value' | 'label' | 'meta'> | undefined,
): WaitingOn {
  if (!stage) return 'team';
  const configured = stage.meta['waitingOn'];
  if (typeof configured === 'string' && (valid as readonly string[]).includes(configured))
    return configured as WaitingOn;

  const text = normaliseText(`${stage.value} ${stage.label}`);
  if (text.includes('closed')) return 'none';
  if (text.includes('price') || text.includes('offer') || text.includes('negotiation')) return 'md';
  if (text.includes('detailssent') || text.includes('sitevisit')) return 'customer';
  return 'team'; // New, Called, Called back and any custom stage
}
