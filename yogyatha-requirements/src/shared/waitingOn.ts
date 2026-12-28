import type { ListOptionRecord, WaitingOn } from './types';
import { normaliseText } from './matching';

const valid: readonly WaitingOn[] = ['team', 'customer', 'md', 'none'];

/** A stage that ends the sale: moving a card there asks first and records "Sale registered". */
export const isClosedStage = (stage: Pick<ListOptionRecord, 'value' | 'label'> | undefined): boolean =>
  !!stage && normaliseText(`${stage.value} ${stage.label}`).includes('closed');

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

  if (isClosedStage(stage)) return 'none';
  const text = normaliseText(`${stage.value} ${stage.label}`);
  if (text.includes('price') || text.includes('offer') || text.includes('negotiation')) return 'md';
  if (text.includes('detailssent') || text.includes('sitevisit')) return 'customer';
  return 'team'; // New, Called, Called back and any custom stage
}
