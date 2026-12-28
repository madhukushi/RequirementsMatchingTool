import { useCallback, useEffect, useRef, useState } from 'react';
import type { AddFieldInput, AdminForms, AdminListSummary, IpcResult } from '../../../shared/ipc';
import type { FormDefinition } from '../../../shared/types';
import { strings } from '../../strings';

export interface Notice {
  kind: 'ok' | 'error';
  text: string;
}

type Phase = 'loading' | 'ready' | 'error';

/**
 * The three forms with their drafts, and the lists, for Form settings. Every change goes to the main process, which
 * checks the rules and sends back all three forms, so the screen never shows something the rules would refuse.
 * Changes run one after another, each starting from the result of the one before.
 */
export function useAdminForms() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [forms, setForms] = useState<AdminForms | null>(null);
  const [lists, setLists] = useState<AdminListSummary[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef<AdminForms | null>(null);
  const lastError = useRef('');

  const refreshLists = useCallback(async () => {
    const res = await window.api.lists.adminOverview();
    if (res.ok) setLists(res.data);
    return res.ok;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([window.api.forms.adminAll(), window.api.lists.adminOverview()]).then(([f, l]) => {
      if (cancelled) return;
      if (f.ok && l.ok) {
        latest.current = f.data;
        setForms(f.data);
        setLists(l.data);
        setPhase('ready');
      } else setPhase('error');
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setPhase('loading');
    setAttempt((n) => n + 1);
  }, []);

  /** Runs one change. `send` gets the forms as they are now. Returns true when it worked. */
  const run = useCallback(
    (send: (current: AdminForms) => Promise<IpcResult<AdminForms>> | null, okText?: string) => {
      const job = queue.current.then(async () => {
        const current = latest.current;
        if (!current) return false;
        const pending = send(current);
        if (!pending) return true;
        setBusy(true);
        try {
          const res = await pending;
          if (res.ok) {
            latest.current = res.data;
            setForms(res.data);
            lastError.current = '';
            setNotice(okText ? { kind: 'ok', text: okText } : null);
            return true;
          }
          lastError.current = res.message || strings.admin.saveFailed;
          setNotice({ kind: 'error', text: lastError.current });
          return false;
        } catch {
          lastError.current = strings.admin.saveFailed;
          setNotice({ kind: 'error', text: lastError.current });
          return false;
        } finally {
          setBusy(false);
        }
      });
      queue.current = job;
      return job;
    },
    [],
  );

  const save = useCallback(
    (build: (current: AdminForms) => FormDefinition[]) =>
      run((current) => {
        const definitions = build(current);
        return definitions.length > 0 ? window.api.forms.saveDrafts(definitions) : null;
      }),
    [run],
  );

  const addField = useCallback(
    (input: AddFieldInput) =>
      run(async () => {
        const res = await window.api.forms.addField(input);
        // A new list is made in the same step, so the lists on screen are read again.
        if (res.ok) await refreshLists();
        return res;
      }),
    [run, refreshLists],
  );

  /** `count` is how many forms have changes, for the message. */
  const publish = useCallback(
    (count: number) => run(() => window.api.forms.publishAll(), strings.admin.published(count)),
    [run],
  );

  /** The message of the last change that failed, for a dialog that shows it in place. */
  const latestError = useCallback(() => lastError.current, []);

  return {
    phase,
    retry,
    forms,
    lists,
    notice,
    setNotice,
    busy,
    save,
    addField,
    publish,
    refreshLists,
    latestError,
  };
}
