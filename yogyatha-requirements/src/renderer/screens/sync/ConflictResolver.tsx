import { useMemo, useState } from 'react';
import type { ConflictInfo } from '../../../shared/ipc';
import { Button } from '../../components/Button';
import { strings } from '../../strings';
import { diffRecords, mergeRecords, showValue } from './conflictDiff';
import styles from './Conflict.module.css';

const t = strings.conflict;

interface Props {
  conflict: ConflictInfo;
  /** Name of the person whose change is on the shared copy. */
  who: string | null;
  /** Stored value to the words shown for it. */
  labels?: ReadonlyMap<string, string>;
  index: number;
  total: number;
  busy: boolean;
  error: string | null;
  onResolve: (
    resolution:
      { choice: 'mine' } | { choice: 'theirs' } | { choice: 'merge'; merged: Record<string, unknown> },
  ) => void;
}

/** What the record is, in words, for the first line. */
export function conflictTitle(c: ConflictInfo): string {
  const row = c.theirs;
  if (c.table === 'requirements') return `${String(row['number'] ?? '')} ${String(row['name'] ?? '')}`.trim();
  const named = row['name'] ?? row['label'] ?? row['title'];
  return typeof named === 'string' && named ? named : c.table;
}

/** Your version and theirs side by side, field by field. Never decides for the person. */
export function ConflictResolver({ conflict, who, labels, index, total, busy, error, onResolve }: Props) {
  const [merging, setMerging] = useState(false);
  const diffs = useMemo(() => diffRecords(conflict.mine, conflict.theirs), [conflict]);
  const [theirsPicked, setTheirsPicked] = useState<ReadonlySet<string>>(new Set());

  const toggle = (path: string, theirs: boolean) =>
    setTheirsPicked((prev) => {
      const next = new Set(prev);
      if (theirs) next.add(path);
      else next.delete(path);
      return next;
    });

  return (
    <div className={styles.wrap}>
      {total > 1 && <p className={`${styles.position} text-small`}>{t.position(index + 1, total)}</p>}
      <p>{t.intro(conflictTitle(conflict), who ?? t.someone)}</p>
      {diffs.length === 0 ? (
        <p className="text-small">{t.sameAfterAll}</p>
      ) : (
        <table className={styles.table}>
          <caption className="visually-hidden">{t.title}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-small-strong">
                {t.colField}
              </th>
              <th scope="col" className="text-small-strong">
                {t.colMine}
              </th>
              <th scope="col" className="text-small-strong">
                {t.colTheirs}
              </th>
            </tr>
          </thead>
          <tbody>
            {diffs.map((d) => (
              <tr key={d.path}>
                <th scope="row" className="text-body-strong">
                  {d.label}
                </th>
                <td>
                  {merging ? (
                    <label className={styles.pick}>
                      <input
                        type="radio"
                        name={`pick-${d.path}`}
                        aria-label={`${t.pick(d.label)}: ${t.mine}`}
                        checked={!theirsPicked.has(d.path)}
                        onChange={() => toggle(d.path, false)}
                      />
                      <span>{showValue(d.mine, labels)}</span>
                    </label>
                  ) : (
                    showValue(d.mine, labels)
                  )}
                </td>
                <td>
                  {merging ? (
                    <label className={styles.pick}>
                      <input
                        type="radio"
                        name={`pick-${d.path}`}
                        aria-label={`${t.pick(d.label)}: ${t.theirs}`}
                        checked={theirsPicked.has(d.path)}
                        onChange={() => toggle(d.path, true)}
                      />
                      <span>{showValue(d.theirs, labels)}</span>
                    </label>
                  ) : (
                    showValue(d.theirs, labels)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        {merging ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setMerging(false)}>
              {t.back}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                onResolve({
                  choice: 'merge',
                  merged: mergeRecords(conflict.mine, conflict.theirs, diffs, theirsPicked),
                })
              }
            >
              {t.saveMerged}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={busy || diffs.length === 0}
              onClick={() => setMerging(true)}
            >
              {t.merge}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => onResolve({ choice: 'theirs' })}>
              {t.useTheirs}
            </Button>
            <Button disabled={busy} onClick={() => onResolve({ choice: 'mine' })}>
              {t.keepMine}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
