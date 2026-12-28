import { useEffect, useState } from 'react';
import type { MatchSummary } from '../../../shared/matches';
import type { Requirement } from '../../../shared/types';
import { Button } from '../../components/Button';
import { GitCompare } from '../../components/icons';
import { matchesPath } from '../../routes';
import { strings } from '../../strings';
import styles from './RequirementScreen.module.css';

const t = strings.matches;

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; summary: MatchSummary };

interface MatchesStripProps {
  /** The saved record. Leave out for a requirement that has not been saved yet. */
  record: Requirement | null;
  navigate: (path: string) => void;
}

/** The strip under the call notes (screen 1A): how many matches there are, and a way into screen 4. */
export function MatchesStrip({ record, navigate }: MatchesStripProps) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const id = record?.id;
  // A saved change to the record can change its matches, so the count is read again.
  const changedAt = record?.updatedAt;

  useEffect(() => {
    if (!id) return;
    let active = true;
    void window.api.matches.summary(id).then((res) => {
      if (!active) return;
      setState(res.ok ? { kind: 'ready', summary: res.data } : { kind: 'failed' });
    });
    return () => {
      active = false;
    };
  }, [id, changedAt]);

  const owner = !!record && record.party !== 'buyer';
  let title: string;
  let body: string = owner ? t.stripFromOwner : t.stripFromBuyer;
  if (!record) {
    title = t.stripSaveFirst;
    body = '';
  } else if (state.kind === 'loading') {
    title = t.stripLoading;
  } else if (state.kind === 'failed') {
    title = t.stripFailed;
    body = '';
  } else if (state.summary.count > 0) {
    title = (owner ? t.stripOwner : t.stripBuyer)(state.summary.count);
  } else {
    title = state.summary.checked === 0 && !owner ? t.stripNoFiles : t.stripNone;
    body = '';
  }

  return (
    <div className={styles.matches}>
      <GitCompare size={20} aria-hidden="true" className={styles.matchesIcon} />
      <div className={styles.matchesText}>
        <div className="text-body-strong">{title}</div>
        {body && <div className="text-small">{body}</div>}
      </div>
      <Button
        variant="secondary"
        disabled={!record}
        onClick={() => record && navigate(matchesPath(record.id))}
      >
        {strings.requirement.seeMatches}
      </Button>
    </div>
  );
}
