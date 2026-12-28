import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LabelOf } from '../../../shared/summary';
import type { ListOptionRecord, Requirement, UserRecord, WaitingOn } from '../../../shared/types';

export type TimeRange = 'today' | 'week' | 'month' | 'all';
export const timeRanges: readonly TimeRange[] = ['today', 'week', 'month', 'all'];

/** The three waiting states the counters count. "Nobody" (a closed sale) has no counter. */
export const counted = ['team', 'customer', 'md'] as const satisfies readonly WaitingOn[];

/** The moment a record must have been updated at or after. Today starts at midnight; the week and month roll back 7 and 30 days. */
export function cutoffFor(range: TimeRange, now: Date): number {
  if (range === 'all') return 0;
  if (range === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return now.getTime() - (range === 'week' ? 7 : 30) * 86_400_000;
}

type Phase = 'loading' | 'ready' | 'error';

export type ColumnStage = Pick<ListOptionRecord, 'value' | 'label'>;

export interface Column {
  stage: ColumnStage;
  cards: Requirement[];
}

/**
 * Loads the board: the requirements, the stages (the columns) and the people. Counters and columns come from the
 * same filtered records, so they always agree. A move is saved at once and the board follows the saved record.
 */
export function useWorkflow() {
  const [range, setRange] = useState<TimeRange>('week');
  const [handledBy, setHandledBy] = useState('');
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Requirement[]>([]);
  const [stages, setStages] = useState<ListOptionRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [sizes, setSizes] = useState<ListOptionRecord[]>([]);
  const [propertyTypes, setPropertyTypes] = useState<ListOptionRecord[]>([]);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState('');
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    let active = true;
    void window.api.requirements.list(handledBy ? { handledBy } : {}).then((res) => {
      if (!active) return;
      if (res.ok) {
        setRows(res.data);
        setPhase('ready');
      } else {
        setError(res.message);
        setPhase('error');
      }
    });
    return () => {
      active = false;
    };
  }, [handledBy, version]);

  // Records that arrive from the shared database show up at once.
  useEffect(
    () =>
      window.api.sync.onStatus((status) => {
        if (status.kind === 'upToDate') setVersion((v) => v + 1);
      }),
    [],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      window.api.lists.options('stages'),
      window.api.lists.options('sizes'),
      window.api.lists.options('propertyTypes'),
      window.api.session.users(),
    ]).then(([st, sz, pt, us]) => {
      if (!active) return;
      const live = (r: typeof st) => (r.ok ? r.data.filter((o) => !o.deletedAt) : []);
      setStages(live(st));
      setSizes(live(sz));
      setPropertyTypes(live(pt));
      setUsers(us.ok ? us.data : []);
    });
    return () => {
      active = false;
    };
  }, [version]);

  const visible = useMemo(() => {
    const from = cutoffFor(range, new Date());
    return rows.filter((r) => new Date(r.updatedAt).getTime() >= from);
  }, [rows, range]);

  const counts = useMemo(() => {
    const c: Record<(typeof counted)[number], number> = { team: 0, customer: 0, md: 0 };
    for (const r of visible) if (r.waitingOn !== 'none') c[r.waitingOn] += 1;
    return c;
  }, [visible]);

  // One column for each active stage, in the order set in Form settings. A stage an admin has since retired still
  // shows, after the others, while a visible record is in it.
  const columns = useMemo<Column[]>(() => {
    const byStage = new Map<string, Requirement[]>();
    for (const r of visible) {
      const cards = byStage.get(r.stage);
      if (cards) cards.push(r);
      else byStage.set(r.stage, [r]);
    }
    const active = stages.filter((s) => s.status === 'active');
    const known = new Set(stages.map((s) => s.value));
    const retired = stages.filter((s) => s.status !== 'active' && byStage.has(s.value));
    const cols: Column[] = [...active, ...retired].map((stage) => ({
      stage,
      cards: byStage.get(stage.value) ?? [],
    }));
    // A record whose stage is not in the list at all still has to be somewhere. It is not dropped.
    for (const [value, cards] of byStage)
      if (!known.has(value)) cols.push({ stage: { value, label: value }, cards });
    return cols;
  }, [visible, stages]);

  const labelOf: LabelOf = useMemo(() => {
    const maps: Record<string, Map<string, string>> = {
      sizes: new Map(sizes.map((o) => [o.value, o.label])),
      propertyTypes: new Map(propertyTypes.map((o) => [o.value, o.label])),
    };
    return (listKey, value) => maps[listKey]?.get(value) ?? value;
  }, [sizes, propertyTypes]);
  const userName = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const retry = useCallback(() => {
    setPhase('loading');
    setVersion((v) => v + 1);
  }, []);

  /** Saves the move. Returns true when it was saved. The board follows the saved record, or the latest data after a failure. */
  const move = useCallback(
    async (
      card: Requirement,
      stage: ColumnStage,
      text: { failed: string; changed: string; moved: string },
    ) => {
      setMessage('');
      // No version is sent: our own sync raises a record's version a moment after a save, and a stale card must not
      // look like someone else's change. If another computer moved it too, the sync raises the conflict for a decision.
      const res = await window.api.requirements.moveStage({ id: card.id, stage: stage.value });
      if (!res.ok) {
        setMessage(res.code === 'STALE' || res.code === 'NOT_FOUND' ? text.changed : text.failed);
        setVersion((v) => v + 1);
        return false;
      }
      setRows((all) => all.map((r) => (r.id === res.data.id ? res.data : r)));
      setAnnounce(text.moved);
      return true;
    },
    [],
  );

  return {
    range,
    setRange,
    handledBy,
    setHandledBy,
    phase,
    error,
    users,
    columns,
    counts,
    total: visible.length,
    labelOf,
    userName,
    message,
    announce,
    move,
    reload,
    retry,
  };
}
