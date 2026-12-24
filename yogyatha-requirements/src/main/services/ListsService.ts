import { findExactOption, normaliseText, suggestOptions, type Suggestion } from '../../shared/matching';
import type { ListOptionRecord, ListRecord } from '../../shared/types';
import type { ServiceContext } from './context';
import { nowIso, syncSoon } from './context';

/**
 * An option's label, its label before the first comma, and its aliases, all normalised. Worked out once per option
 * object; a saved option is a new object, so a changed one is never read from here by mistake.
 */
const optionTerms = new WeakMap<ListOptionRecord, string[]>();
function termsOf(o: ListOptionRecord): string[] {
  let terms = optionTerms.get(o);
  if (!terms) {
    terms = [o.label, o.label.split(',')[0] ?? o.label, ...o.aliases].map(normaliseText);
    optionTerms.set(o, terms);
  }
  return terms;
}

export interface ListSummary {
  list: ListRecord;
  activeCount: number;
  pendingCount: number;
  /** Form fields that use this list, for example "Buyer: Location". Computed from the published forms. */
  usedIn: string[];
}

export interface SuggestResult {
  suggestions: Suggestion[];
  /** The typed text matches a saved option exactly ("Matched to a saved area"). */
  matched: ListOptionRecord | null;
  allowNew: boolean;
}

export class ListsService {
  constructor(private readonly ctx: ServiceContext) {}

  all(): ListSummary[] {
    this.ctx.session.requireUser();
    const forms = this.ctx.cache.list('formConfig');
    return this.ctx.cache.list('lists').map((list) => {
      const opts = this.ctx.cache.list('listOptions').filter((o) => o.listKey === list.key);
      const usedIn = forms.flatMap((f) =>
        f.published.fields.filter((fd) => fd.listKey === list.key).map((fd) => `${f.party}: ${fd.label}`),
      );
      return {
        list,
        activeCount: opts.filter((o) => o.status === 'active').length,
        pendingCount: opts.filter((o) => o.status === 'pending').length,
        usedIn,
      };
    });
  }

  options(listKey: string, status?: ListOptionRecord['status']): ListOptionRecord[] {
    this.ctx.session.requireUser();
    return this.ctx.cache
      .list('listOptions')
      .filter((o) => o.listKey === listKey && (!status || o.status === status))
      .sort((a, b) => a.position - b.position);
  }

  /** Counts come from the data: records for areas, projects for builders. */
  private countOf(listKey: string): (o: ListOptionRecord) => number {
    if (listKey === 'builders') {
      return (o) => (Array.isArray(o.meta['projects']) ? o.meta['projects'].length : 0);
    }
    const reqs = this.ctx.cache.list('requirements');
    if (listKey === 'areas') {
      const counts = new Map<string, number>();
      for (const r of reqs) if (r.locationId) counts.set(r.locationId, (counts.get(r.locationId) ?? 0) + 1);
      return (o) => counts.get(o.id) ?? 0;
    }
    return () => 0;
  }

  suggest(listKey: string, typed: string, limit = 8): SuggestResult {
    this.ctx.session.requireUser();
    const list = this.ctx.cache.list('lists').find((l) => l.key === listKey);
    const options = this.options(listKey);
    return {
      suggestions: suggestOptions(options, typed, { limit, countOf: this.countOf(listKey) }),
      matched: findExactOption(options, typed) ?? null,
      allowNew: list?.allowNew ?? false,
    };
  }

  /**
   * Links typed text to a saved option. When nothing matches and the list lets staff add options, the text becomes a
   * pending option for the admin to review. Returns the matched option, if any.
   */
  linkTyped(listKey: string, typed: string): ListOptionRecord | undefined {
    const text = typed.trim();
    if (!text) return undefined;
    const options = this.ctx.cache
      .list('listOptions', { unordered: true })
      .filter((o) => o.listKey === listKey);
    const needle = normaliseText(text);
    // Same rule as findExactOption, with each option's normalised text kept, so an import of thousands of rows
    // does not normalise every label again for every row.
    const match = needle
      ? options.find((o) => !o.deletedAt && o.status !== 'archived' && termsOf(o).includes(needle))
      : undefined;
    if (match) return match.status === 'active' ? match : undefined;

    const list = this.ctx.cache.list('lists').find((l) => l.key === listKey);
    if (!list?.allowNew) return undefined;
    const alreadyPending = options.some((o) => !o.deletedAt && termsOf(o)[0] === needle);
    if (!alreadyPending) {
      const user = this.ctx.session.requireUser();
      const now = nowIso(this.ctx);
      this.ctx.cache.createLocal(
        'listOptions',
        {
          id: this.ctx.newId(),
          version: 0,
          createdAt: now,
          updatedAt: now,
          updatedBy: user.id,
          listKey,
          label: text,
          value: `pending-${normaliseText(text)}`,
          position: options.length,
          status: 'pending',
          aliases: [],
          meta: { typedBy: user.id },
        },
        now,
      );
      syncSoon(this.ctx);
    }
    return undefined;
  }
}
