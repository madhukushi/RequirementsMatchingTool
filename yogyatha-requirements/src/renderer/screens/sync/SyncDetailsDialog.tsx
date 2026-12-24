import { useCallback, useEffect, useState } from 'react';
import type { ConflictInfo } from '../../../shared/ipc';
import type { SyncStatus } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { strings } from '../../strings';
import { ConflictResolver } from './ConflictResolver';

const t = strings.syncDetails;

interface Props {
  open: boolean;
  sync: SyncStatus;
  onClose: () => void;
}

/**
 * Opens from the title bar when a sync needs attention. Shows the changes that wait for a decision, one at a time,
 * or the plain reason sync stopped.
 */
export function SyncDetailsDialog({ open, sync, onClose }: Props) {
  const [conflicts, setConflicts] = useState<ConflictInfo[]>([]);
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<number> => {
    const res = await window.api.sync.conflicts();
    const list = res.ok ? res.data : [];
    setConflicts(list);
    return list.length;
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void (async () => {
      const [c, u, all] = await Promise.all([
        window.api.sync.conflicts(),
        window.api.session.users(),
        window.api.lists.all(),
      ]);
      // The words for stored values: people by id, and every list option by its value.
      const words = new Map<string, string>(Object.entries(strings.requirement.waitingOptions));
      if (u.ok) for (const x of u.data) words.set(x.id, x.name);
      if (all.ok) {
        const lists = await Promise.all(all.data.map((l) => window.api.lists.options(l.list.key)));
        for (const res of lists) if (res.ok) for (const o of res.data) words.set(o.value, o.label);
      }
      for (const [k, v] of Object.entries(strings.party)) words.set(k, v);
      if (!active) return;
      setConflicts(c.ok ? c.data : []);
      setLabels(words);
    })();
    return () => {
      active = false;
    };
  }, [open]);

  async function resolve(
    conflict: ConflictInfo,
    resolution:
      { choice: 'mine' } | { choice: 'theirs' } | { choice: 'merge'; merged: Record<string, unknown> },
  ) {
    setBusy(true);
    setError(null);
    const res = await window.api.sync.resolve({ seq: conflict.seq, resolution });
    setBusy(false);
    if (!res.ok) {
      setError(strings.conflict.failed);
      return;
    }
    // The last decision closes the dialog. The title bar shows how the sync went.
    if ((await load()) === 0) onClose();
  }

  async function again() {
    setBusy(true);
    await window.api.sync.syncNow();
    await load();
    setBusy(false);
  }

  const first = conflicts[0];
  const reason =
    sync.kind === 'problem'
      ? sync.message
      : sync.kind === 'offline'
        ? strings.sync.offline(sync.waiting)
        : t.nothing;

  return (
    <Dialog
      open={open}
      wide
      title={first ? strings.conflict.title : t.title}
      onClose={onClose}
      closeLabel={t.close}
      actions={
        first ? null : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {t.close}
            </Button>
            <Button disabled={busy} onClick={() => void again()}>
              {t.tryAgain}
            </Button>
          </>
        )
      }
    >
      {first ? (
        <ConflictResolver
          key={first.seq}
          conflict={first}
          who={
            typeof first.theirs['updatedBy'] === 'string'
              ? (labels.get(first.theirs['updatedBy']) ?? null)
              : null
          }
          labels={labels}
          index={0}
          total={conflicts.length}
          busy={busy}
          error={error}
          onResolve={(r) => void resolve(first, r)}
        />
      ) : (
        <>
          <p role="status">{reason}</p>
          {sync.kind === 'problem' && !!sync.waiting && <p>{t.waiting(sync.waiting)}</p>}
        </>
      )}
    </Dialog>
  );
}
