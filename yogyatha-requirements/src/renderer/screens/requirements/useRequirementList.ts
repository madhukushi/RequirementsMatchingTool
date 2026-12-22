import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ListOptionRecord, Requirement, UserRecord } from '../../../shared/types';
import type { LabelOf } from '../../../shared/summary';
import type { PartyChoice } from './PartyFilter';

export interface ListFilters {
  party: PartyChoice;
  propertyType: string;
  locationId: string;
  stage: string;
  search: string;
}

export const noFilters: ListFilters = {
  party: 'all',
  propertyType: '',
  locationId: '',
  stage: '',
  search: '',
};
export const hasFilters = (f: ListFilters) =>
  f.party !== 'all' || !!(f.propertyType || f.locationId || f.stage || f.search.trim());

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
  };
}

/** Loads the requirements for the list, the options for the filters, and keeps them current as filters change. */
export function useRequirementList(isAdmin: boolean) {
  const [filters, setFilters] = useState<ListFilters>(noFilters);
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
    ])
      .then(([list, count, deleted]) => {
        if (!active) return; // a newer search is already on its way
        if (!list.ok) throw new Error(list.message);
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
    return (listKey, value) => maps[listKey]?.get(value) ?? value;
  }, [sizes, propertyTypes]);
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
