import { useEffect, useState } from 'react';
import type { Requirement } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { PartyTag } from '../../components/PartyTag';
import { Search } from '../../components/icons';
import { matchesPath } from '../../routes';
import { PageHeader } from '../../shell/PageHeader';
import { strings } from '../../strings';
import styles from './Matches.module.css';

const t = strings.matches;
const shown = 12;

/**
 * The Matches page opened from the menu, before any requirement is chosen. The design only shows a chosen record,
 * so this is a plain search list built from the existing field and tag. No Figma design.
 */
export function ChooseRequirement({ navigate }: { navigate: (path: string) => void }) {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Requirement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    // The list is short while typing, and a person who searches rarely needs more than a few rows.
    void window.api.requirements.list(search.trim() ? { search: search.trim() } : {}).then((res) => {
      if (!active) return;
      setFailed(!res.ok);
      if (res.ok) setRows(res.data.filter((r) => r.waitingOn !== 'none'));
    });
    return () => {
      active = false;
    };
  }, [search, attempt]);

  return (
    <div className={styles.screen}>
      <PageHeader title={t.chooseTitle} subtitle={t.chooseSubtitle} />
      <div className={styles.chooser}>
        <Field
          label={t.choosePrompt}
          placeholder={t.chooseSearch}
          icon={Search}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {failed ? (
          <div role="alert" className={styles.empty}>
            <p>{t.chooseFailed}</p>
            <Button onClick={() => setAttempt((n) => n + 1)}>{t.tryAgain}</Button>
          </div>
        ) : rows === null ? (
          <p role="status" className={styles.footer}>
            {t.chooseLoading}
          </p>
        ) : rows.length === 0 ? (
          <p role="status" className={styles.footer}>
            {t.chooseNone}
          </p>
        ) : (
          <ul className={styles.chooseList}>
            {rows.slice(0, shown).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className={styles.chooseRow}
                  onClick={() => navigate(matchesPath(r.id))}
                >
                  <PartyTag party={r.party} />
                  <span className="text-body-strong">{r.name}</span>
                  <span className={`${styles.line} text-small`}>{r.number}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
