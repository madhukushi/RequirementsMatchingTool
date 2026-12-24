import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  FieldDefinition,
  ListOptionRecord,
  Requirement,
  UserRecord,
  WaitingOn,
} from '../../../shared/types';
import type { LabelOf } from '../../../shared/summary';
import type { PartyChoice } from './PartyFilter';

export interface ListFilters {
  party: PartyChoice;
  propertyType: string;
  locationId: string;
  stage: string;
  search: string;
  /** Only records with a follow-up date that is today, or before today. */
  followUp: '' | 'today' | 'overdue';
  /** Only records handled by this person (set by the "My follow-ups" choices). */
  handledBy: string;
  /** Only records waiting on this person or group. Starts fresh each visit. */
  waitingOn: '' | Exclude<WaitingOn, 'none'>;
}

export const noFilters: ListFilters = {
  party: 'all',
  propertyType: '',
  locationId: '',
  stage: '',
  search: '',
  followUp: '',
  handledBy: '',
  waitingOn: '',
};
export const hasFilters = (f: ListFilters) =>
  f.party !== 'all' ||
  !!(
    f.propertyType ||
    f.locationId ||
    f.stage ||
    f.search.trim() ||
    f.followUp ||
    f.handledBy ||
    f.waitingOn
  );

/**
 * The party, property type, location and stage choices are kept for the next visit, one set per person on this PC.
 * Search and the follow-up choices start fresh each time.
 */
const savedKey = (userId: string) => `yogyatha.listFilters.${userId}`;
function loadSaved(userId: string): ListFilters {
  try {
    const raw = window.localStorage.getItem(savedKey(userId));
    const saved = raw ? (JSON.parse(raw) as Partial<ListFilters>) : {};
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    const party = saved.party;
    return {
      ...noFilters,
      party: party === 'buyer' || party === 'seller' || party === 'builder' ? party : 'all',
      propertyType: text(saved.propertyType),
      locationId: text(saved.locationId),
      stage: text(saved.stage),
    };
  } catch {
    return noFilters;
  }
}

const searchDelay = 120;

type Phase = 'loading' | 'ready' | 'error';

/** The query the main process understands. Empty filters are left out. */
export function queryOf(f: ListFilters) {
  return {
    ...(f.party !== 'all' ? { party: f.party } : {}),
    ...(f.propertyType ? { propertyType: f.propertyType } : {}),
    ...(f.locationId ? { locationId: f.locationId } : {}),
    ...(f.stage ? { stage: f.stage } : {}),
    ...(f.search.trim() ? { search: f.search.trim() } : {}),
    ...(f.followUp ? { followUp: f.followUp } : {}),
    ...(f.handledBy ? { handledBy: f.handledBy } : {}),
    ...(f.waitingOn ? { waitingOn: f.waitingOn } : {}),
  };
}

/** Loads the requirements for the list, the options for the filters, and keeps them current as filters change. */
export function useRequirementList(isAdmin: boolean, userId: string) {
  const [filters, setFilters] = useState<ListFilters>(() => loadSaved(userId));
  const [typed, setTyped] = useState('');
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Requirement[]>([]);
  const [total, setTotal] = useState(0);
  const [deletedCount, setDeletedCount] = useState(0);
  const [stages, setStages] = useState<ListOptionRecord[]>([]);
  const [propertyTypes, setPropertyTypes] = useState<ListOptionRecord[]>([]);
  const [sizes, setSizes] = useState<ListOptionRecord[]>([]);
  const [areas, setAreas] = useState<ListOptionRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [version, setVersion] = useState(0);
  const [followUps, setFollowUps] = useState({ today: 0, overdue: 0 });
  // Fields an admin chose to show as a column (Form settings, "Show in the records list").
  const [extraFields, setExtraFields] = useState<FieldDefinition[]>([]);
  const [extraOptions, setExtraOptions] = useState<Record<string, ListOptionRecord[]>>({});

  // The search box updates at once; the list follows a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(
      () => setFilters((f) => (f.search === typed ? f : { ...f, search: typed })),
      searchDelay,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  // Loads again when a filter changes, or when `version` is bumped after a delete, restore, import or sync.
  useEffect(() => {
    let active = true;
    void Promise.all([
      window.api.requirements.list(queryOf(filters)),
      window.api.requirements.count(),
      isAdmin ? window.api.requirements.listDeleted() : Promise.resolve(null),
      window.api.requirements.followUpCounts(),
    ])
      .then(([list, count, deleted, due]) => {
        if (!active) return; // a newer search is already on its way
        if (!list.ok) throw new Error(list.message);
        setFollowUps(due.ok ? due.data : { today: 0, overdue: 0 });
        setRows(list.data);
        setTotal(count.ok ? count.data : list.data.length);
        setDeletedCount(deleted?.ok ? deleted.data.length : 0);
        setPhase('ready');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '');
        setPhase('error');
      });
    return () => {
      active = false;
    };
  }, [filters, isAdmin, version]);

  // Remember the choices for next time.
  useEffect(() => {
    const { party, propertyType, locationId, stage } = filters;
    try {
      window.localStorage.setItem(
        savedKey(userId),
        JSON.stringify({ party, propertyType, locationId, stage }),
      );
    } catch {
      // Storage can be unavailable; the choices then last only for this visit.
    }
  }, [filters, userId]);

  // Records that arrive from the shared database (another computer saved, or our own save finished) show up at once.
  useEffect(
    () =>
      window.api.sync.onStatus((status) => {
        if (status.kind === 'upToDate') setVersion((v) => v + 1);
      }),
    [],
  );

  // The filter lists and the names behind ids are loaded once.
  useEffect(() => {
    let active = true;
    void Promise.all([
      window.api.lists.options('stages'),
      window.api.lists.options('propertyTypes'),
      window.api.lists.options('sizes'),
      window.api.lists.options('areas'),
      window.api.session.users(),
    ]).then(([st, pt, sz, ar, us]) => {
      if (!active) return;
      const live = (r: typeof st) => (r.ok ? r.data.filter((o) => !o.deletedAt) : []);
      setStages(live(st));
      setPropertyTypes(live(pt));
      setSizes(live(sz));
      setAreas(live(ar));
      setUsers(us.ok ? us.data : []);
    });
    return () => {
      active = false;
    };
  }, []);

  // The published forms say which extra columns the list has. They are read again when the shared data changes.
  useEffect(() => {
    let active = true;
    void Promise.all((['buyer', 'seller', 'builder'] as const).map((p) => window.api.forms.get(p))).then(
      (results) => {
        if (!active) return;
        const seen = new Set<string>();
        const fields: FieldDefinition[] = [];
        for (const res of results)
          if (res.ok)
            for (const f of res.data.fields)
              if (f.shown && f.showInList && f.storeIn === 'data' && !seen.has(f.key)) {
                seen.add(f.key);
                fields.push(f);
              }
        setExtraFields(fields);
      },
    );
    return () => {
      active = false;
    };
  }, [version]);

  const extraKeys = [...new Set(extraFields.map((f) => f.listKey).filter((k): k is string => !!k))].join(',');
  useEffect(() => {
    if (!extraKeys) return;
    let active = true;
    const keys = extraKeys.split(',');
    void Promise.all(keys.map((k) => window.api.lists.options(k))).then((results) => {
      if (!active) return;
      const next: Record<string, ListOptionRecord[]> = {};
      results.forEach((res, i) => {
        if (res.ok) next[keys[i] as string] = res.data;
      });
      setExtraOptions(next);
    });
    return () => {
      active = false;
    };
  }, [extraKeys]);

  const retry = useCallback(() => {
    setPhase('loading');
    setVersion((v) => v + 1);
  }, []);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const change = useCallback((patch: Partial<ListFilters>) => {
    if ('search' in patch) {
      setTyped(patch.search ?? '');
      return;
    }
    setFilters((f) => ({ ...f, ...patch }));
  }, []);
  const clear = useCallback(() => {
    setTyped('');
    setFilters(noFilters);
  }, []);

  const labelOf: LabelOf = useMemo(() => {
    const maps: Record<string, Map<string, string>> = {
      sizes: new Map(sizes.map((o) => [o.value, o.label])),
      propertyTypes: new Map(propertyTypes.map((o) => [o.value, o.label])),
    };
    for (const [key, options] of Object.entries(extraOptions))
      maps[key] ??= new Map(options.map((o) => [o.value, o.label]));
    return (listKey, value) => maps[listKey]?.get(value) ?? value;
  }, [sizes, propertyTypes, extraOptions]);
  const stageLabel = useMemo(() => new Map(stages.map((o) => [o.value, o.label])), [stages]);
  const userName = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);

  return {
    filters: { ...filters, search: typed },
    change,
    clear,
    phase,
    error,
    rows,
    total,
    deletedCount,
    followUps,
    extraFields,
    stages,
    propertyTypes,
    areas,
    labelOf,
    stageLabel,
    userName,
    retry,
    reload,
  };
}
