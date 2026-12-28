import { useCallback, useEffect, useMemo, useState } from 'react';
import type { OpenedRequirement } from '../../../shared/ipc';
import type { DuplicateMatch } from '../../../main/services/RequirementsService';
import type { RequirementDraft, RequirementValuesInput } from '../../../shared/schemas';
import type {
  CallNote,
  FormDefinition,
  ListOptionRecord,
  Party,
  Requirement,
  UserRecord,
} from '../../../shared/types';
import { waitingOnForStage } from '../../../shared/waitingOn';
import {
  editableFields,
  listKeysOf,
  stateFromValues,
  tidy,
  toValues,
  validateForm,
  type FieldValue,
  type FormErrors,
  type FormState,
  type HeaderValues,
} from '../../forms/formModel';
import type { SessionUser } from '../../state/session';
import { strings } from '../../strings';
import type { NoteView } from './CallNotesPanel';
import { shortTime } from './formatting';
import type { StagedPhoto } from './usePhotos';

export interface Notice {
  kind: 'ok' | 'error';
  text: string;
}

interface PendingNote {
  callWith: Party;
  body: string;
  notedAt: string;
}

type Phase = 'loading' | 'ready' | 'notFound' | 'error';

/** A message that should still show after the screen reloads for the record's own address. */
let carried: Notice | null = null;

const flatOf = (r: Requirement): RequirementDraft => ({
  party: r.party,
  name: r.name,
  locationText: r.locationText,
  ...(r.gpsUrl ? { gpsUrl: r.gpsUrl } : {}),
  ...(r.builderText ? { builderText: r.builderText } : {}),
  contact: r.contact,
  ...(r.altContact ? { altContact: r.altContact } : {}),
  stage: r.stage,
  waitingOn: r.waitingOn,
  handledBy: r.handledBy,
  ...(r.followUpOn ? { followUpOn: r.followUpOn } : {}),
  data: r.data,
  formVersion: r.formVersion,
});

interface Args {
  /** The record's id from the address, or undefined for a new requirement. */
  routeId?: string;
  me: SessionUser;
  navigate: (path: string, options?: { replace?: boolean }) => void;
}

/** All the state of the requirement screen: loading, editing, Save, Save changes and call notes. */
export function useRequirementForm({ routeId, me, navigate }: Args) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [opened, setOpened] = useState<OpenedRequirement | null>(null);
  const [forms, setForms] = useState<Partial<Record<Party, FormDefinition>>>({});
  const [options, setOptions] = useState<Record<string, ListOptionRecord[]>>({});
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [stages, setStages] = useState<ListOptionRecord[]>([]);

  const [party, setParty] = useState<Party>('buyer');
  const [state, setState] = useState<FormState>({});
  const [initial, setInitial] = useState<FormState>({});
  const [base, setBase] = useState<RequirementDraft>({});
  const [header, setHeader] = useState<HeaderValues>({
    stage: 'new',
    handledBy: me.id,
    waitingOn: 'team',
    followUpOn: '',
  });
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [staleOpen, setStaleOpen] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);

  const [notes, setNotes] = useState<CallNote[]>([]);
  const [notesError, setNotesError] = useState<string | undefined>();
  const [pendingNotes, setPendingNotes] = useState<PendingNote[]>([]);
  const [pendingPhotos, setPendingPhotos] = useState<StagedPhoto[]>([]);

  const form = forms[party];
  const record = opened?.requirement ?? null;

  // Other records with the same mobile number. Saving is never blocked: a family can share one number.
  const digitsOf = (v: FieldValue | undefined) => (typeof v === 'string' ? v.replace(/\D/g, '') : '');
  const numbersKey = [digitsOf(state['contact']), digitsOf(state['altContact'])]
    .filter((d) => d.length === 10)
    .join(',');
  const [found, setFound] = useState<{ key: string; list: DuplicateMatch[] }>({ key: '', list: [] });
  const recordId = record?.id;
  useEffect(() => {
    if (!numbersKey) return;
    let cancelled = false;
    void Promise.all(numbersKey.split(',').map((n) => window.api.requirements.duplicates(n, recordId))).then(
      (results) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const list: DuplicateMatch[] = [];
        for (const r of results) {
          if (!r.ok) continue;
          for (const m of r.data) {
            if (!seen.has(m.id)) {
              seen.add(m.id);
              list.push(m);
            }
          }
        }
        setFound({ key: numbersKey, list });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [numbersKey, recordId]);
  const duplicates = found.key === numbersKey ? found.list : [];

  // ---- loading ----

  const loadOptions = useCallback(async (def: FormDefinition, known: Record<string, ListOptionRecord[]>) => {
    const missing = listKeysOf(def).filter((k) => !known[k]);
    const loaded = await Promise.all(missing.map((k) => window.api.lists.options(k)));
    const next = { ...known };
    missing.forEach((k, i) => {
      const res = loaded[i];
      next[k] = res?.ok ? res.data : [];
    });
    return next;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setPhase('loading');
      try {
        const [stagesRes, usersRes, openedRes] = await Promise.all([
          window.api.lists.options('stages'),
          window.api.session.users(),
          routeId ? window.api.requirements.get(routeId) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        if (!stagesRes.ok) throw new Error(stagesRes.message);
        if (!usersRes.ok) throw new Error(usersRes.message);
        if (openedRes && !openedRes.ok) {
          if (openedRes.code === 'NOT_FOUND') setPhase('notFound');
          else {
            setLoadError(openedRes.message);
            setPhase('error');
          }
          return;
        }
        const op = openedRes?.ok ? openedRes.data : null;
        const activeStages = stagesRes.data.filter((s) => s.status === 'active' && !s.deletedAt);
        const firstStage = activeStages[0];

        const saved: RequirementDraft | null =
          op?.draft?.values ?? (op?.requirement ? flatOf(op.requirement) : null);
        const flat: RequirementDraft = saved ?? {
          party: 'buyer',
          stage: firstStage?.value ?? 'new',
          handledBy: me.id,
          waitingOn: waitingOnForStage(firstStage),
          data: {},
        };
        const nextParty = flat.party ?? 'buyer';
        const formRes = await window.api.forms.get(nextParty);
        if (cancelled) return;
        if (!formRes.ok) throw new Error(formRes.message);
        const nextOptions = await loadOptions(formRes.data, {});
        const notesRes = op?.requirement ? await window.api.callNotes.list(op.requirement.id) : null;
        if (cancelled) return;

        const nextState = stateFromValues(formRes.data, flat);
        setOpened(op);
        setUsers(usersRes.data);
        setStages(stagesRes.data);
        setForms({ [nextParty]: formRes.data });
        setOptions(nextOptions);
        setParty(nextParty);
        setBase(flat);
        setState(nextState);
        setInitial(nextState);
        setHeader({
          stage: flat.stage ?? firstStage?.value ?? 'new',
          handledBy: flat.handledBy ?? me.id,
          waitingOn: flat.waitingOn ?? 'team',
          followUpOn: flat.followUpOn ?? '',
        });
        setPendingNotes(op?.draft?.values.pendingNotes ?? []);
        setPendingPhotos(op?.draft?.values.pendingPhotos ?? []);
        setNotes(notesRes?.ok ? notesRes.data : []);
        setNotesError(notesRes && !notesRes.ok ? strings.notes.loadFailed : undefined);
        setTouched(new Set());
        setSubmitted(false);
        setDraftSaved(false);
        if (carried) {
          setNotice(carried);
          carried = null;
        }
        setPhase('ready');
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : strings.requirement.loadFailed);
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [routeId, reloadKey, me.id, loadOptions]);

  // ---- values ----

  /** The form as the main process takes it. Used for Save, Save changes and switching party. */
  const currentValues = useCallback(
    (def: FormDefinition, forParty: Party): RequirementValuesInput =>
      toValues(def, forParty, state, initial, base, header),
    [state, initial, base, header],
  );

  const errors: FormErrors = useMemo(() => (form ? validateForm(form, state) : {}), [form, state]);
  /** Errors show after the person leaves a field or presses Save changes. */
  const visibleErrors = useMemo(() => {
    const out: FormErrors = {};
    for (const [key, message] of Object.entries(errors))
      if (submitted || touched.has(key)) out[key] = message;
    return out;
  }, [errors, touched, submitted]);

  const setField = useCallback((key: string, value: FieldValue) => {
    setState((s) => ({ ...s, [key]: value }));
    setNotice(null);
  }, []);

  const blurField = useCallback(
    (key: string) => {
      setTouched((t) => new Set(t).add(key));
      const def = form ? editableFields(form).find((f) => f.key === key) : undefined;
      if (def) setState((s) => ({ ...s, [key]: tidy(def, s[key]) }));
    },
    [form],
  );

  const changeParty = useCallback(
    async (next: Party) => {
      if (next === party || !form) return;
      const carriedValues = { ...currentValues(form, party), party: next };
      const known = forms[next];
      let def = known;
      if (!def) {
        const res = await window.api.forms.get(next);
        if (!res.ok) {
          setNotice({ kind: 'error', text: res.message });
          return;
        }
        def = res.data;
        setForms((f) => ({ ...f, [next]: res.data }));
      }
      setOptions(await loadOptions(def, options));
      const nextState = stateFromValues(def, carriedValues);
      setParty(next);
      setBase(carriedValues);
      setState(nextState);
      setInitial(nextState);
      setTouched(new Set());
      setSubmitted(false);
    },
    [party, form, forms, options, currentValues, loadOptions],
  );

  const setStage = useCallback(
    (value: string) => {
      // The waiting-on choice follows the stage until the person picks a different one (docs/07).
      const option = stages.find((s) => s.value === value);
      setHeader((h) => ({ ...h, stage: value, waitingOn: waitingOnForStage(option) }));
    },
    [stages],
  );
  const setHandledBy = useCallback((value: string) => setHeader((h) => ({ ...h, handledBy: value })), []);
  const setFollowUpOn = useCallback((value: string) => setHeader((h) => ({ ...h, followUpOn: value })), []);
  const setWaitingOn = useCallback(
    (value: HeaderValues['waitingOn']) => setHeader((h) => ({ ...h, waitingOn: value })),
    [],
  );

  // ---- Save and Save changes ----

  const saveDraft = useCallback(async () => {
    if (!form) return;
    setBusy(true);
    try {
      const values: RequirementDraft = {
        ...currentValues(form, party),
        ...(pendingNotes.length > 0 ? { pendingNotes } : {}),
        ...(pendingPhotos.length > 0 ? { pendingPhotos } : {}),
      };
      const res = await window.api.requirements.saveDraft({ ...(routeId ? { id: routeId } : {}), values });
      if (!res.ok) {
        setNotice({ kind: 'error', text: res.message || strings.requirement.saveFailed });
        return;
      }
      const message: Notice = {
        kind: 'ok',
        text: strings.requirement.savedDraft(shortTime(res.data.savedAt)),
      };
      if (!routeId) {
        carried = message;
        navigate(`/requirement/${res.data.id}`, { replace: true });
      } else {
        setNotice(message);
        setDraftSaved(true);
      }
    } finally {
      setBusy(false);
    }
  }, [form, party, currentValues, pendingNotes, pendingPhotos, routeId, navigate]);

  const saveChanges = useCallback(
    async (force = false, baseVersionOverride?: number) => {
      if (!form) return;
      setSubmitted(true);
      const problems = validateForm(form, state);
      const firstProblem = editableFields(form).find((f) => problems[f.key]);
      if (firstProblem) {
        setNotice({ kind: 'error', text: strings.requirement.checkFields });
        // A group of chips cannot take the focus itself, so its first chip does.
        const at = document.getElementById(`field-${firstProblem.key}`);
        (at?.getAttribute('role') === 'group' ? at.querySelector('button') : at)?.focus();
        return;
      }
      setBusy(true);
      try {
        const baseVersion = baseVersionOverride ?? opened?.draft?.baseVersion ?? record?.version;
        const res = await window.api.requirements.saveChanges({
          ...(routeId ? { id: routeId } : {}),
          ...(baseVersion !== undefined && record ? { baseVersion } : {}),
          ...(force ? { force: true } : {}),
          values: currentValues(form, party),
        });
        if (!res.ok) {
          if (res.code === 'STALE' && routeId) {
            // A change made by this person's own earlier save is not a conflict. Someone else's is.
            const fresh = await window.api.requirements.get(routeId);
            if (fresh.ok && fresh.data.requirement?.updatedBy === me.id) {
              setBusy(false);
              await saveChanges(false, fresh.data.requirement.version);
              return;
            }
            setStaleOpen(true);
          } else {
            setNotice({ kind: 'error', text: res.message || strings.requirement.saveFailed });
          }
          return;
        }

        const saved = res.data;
        const failed: PendingNote[] = [];
        for (const n of pendingNotes) {
          const added = await window.api.callNotes.add({
            requirementId: saved.id,
            callWith: n.callWith,
            body: n.body,
            notedAt: n.notedAt,
          });
          if (!added.ok) failed.push(n);
        }
        // Pictures added before the record was shared become its photos now.
        let photosFailed = false;
        if (pendingPhotos.length > 0) {
          const attached = await window.api.photos.attachStaged({
            requirementId: saved.id,
            photos: pendingPhotos,
          });
          photosFailed = !attached.ok || attached.data.failed.length > 0;
        }
        const message: Notice =
          failed.length > 0
            ? { kind: 'error', text: strings.notes.saveFailed }
            : photosFailed
              ? { kind: 'error', text: strings.photos.saveFailed }
              : { kind: 'ok', text: strings.requirement.savedShared };
        if (routeId !== saved.id) {
          carried = message;
          navigate(`/requirement/${saved.id}`, { replace: true });
        } else {
          setNotice(message);
          setReloadKey((k) => k + 1);
        }
      } finally {
        setBusy(false);
      }
    },
    [
      form,
      state,
      opened,
      record,
      routeId,
      currentValues,
      party,
      pendingNotes,
      pendingPhotos,
      me.id,
      navigate,
    ],
  );

  // ---- call notes ----

  const userName = useCallback((id: string) => users.find((u) => u.id === id)?.name ?? '', [users]);

  const reloadNotes = useCallback(async () => {
    if (!record) return;
    const res = await window.api.callNotes.list(record.id);
    if (res.ok) {
      setNotes(res.data);
      setNotesError(undefined);
    } else setNotesError(strings.notes.loadFailed);
  }, [record]);

  const noteViews: NoteView[] = useMemo(
    () => [
      ...pendingNotes
        .map((n, i) => ({
          key: `pending-${i}`,
          callWith: n.callWith,
          body: n.body,
          notedAt: n.notedAt,
          by: me.name,
        }))
        .reverse(),
      ...notes.map((n) => ({
        key: n.id,
        callWith: n.callWith,
        body: n.body,
        notedAt: n.notedAt,
        by: userName(n.updatedBy),
      })),
    ],
    [pendingNotes, notes, userName, me.name],
  );

  const addNote = useCallback(
    async (callWith: Party, body: string): Promise<string | null> => {
      if (!record) {
        setPendingNotes((p) => [...p, { callWith, body, notedAt: new Date().toISOString() }]);
        return null;
      }
      const res = await window.api.callNotes.add({ requirementId: record.id, callWith, body });
      if (!res.ok) return res.message;
      await reloadNotes();
      return null;
    },
    [record, reloadNotes],
  );

  const editNote = useCallback(
    async (key: string, body: string): Promise<string | null> => {
      if (key.startsWith('pending-')) {
        const index = Number(key.slice('pending-'.length));
        setPendingNotes((p) => p.map((n, i) => (i === index ? { ...n, body } : n)));
        return null;
      }
      const res = await window.api.callNotes.update({ id: key, body });
      if (!res.ok) return res.message;
      await reloadNotes();
      return null;
    },
    [reloadNotes],
  );

  const deleteNote = useCallback(
    async (key: string): Promise<string | null> => {
      if (key.startsWith('pending-')) {
        const index = Number(key.slice('pending-'.length));
        setPendingNotes((p) => p.filter((_, i) => i !== index));
        return null;
      }
      const res = await window.api.callNotes.remove(key);
      if (!res.ok) return res.message;
      await reloadNotes();
      return null;
    },
    [reloadNotes],
  );

  return {
    phase,
    loadError,
    retry: () => setReloadKey((k) => k + 1),
    isNew: !record,
    record,
    opened,
    hasDraft: opened?.draft != null || draftSaved,
    draftStale: opened?.draft?.stale === true,
    form,
    party,
    state,
    errors: visibleErrors,
    options,
    users,
    stages,
    header,
    notice,
    busy,
    staleOpen,
    setStaleOpen,
    notes: noteViews,
    notesError,
    notesPending: !record,
    pendingPhotos,
    setPendingPhotos,
    setField,
    blurField,
    changeParty,
    setStage,
    setHandledBy,
    setWaitingOn,
    setFollowUpOn,
    duplicates,
    saveDraft,
    saveChanges,
    addNote,
    editNote,
    deleteNote,
    userName,
  };
}
