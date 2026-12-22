import { useEffect, useRef } from 'react';
import { Sparkles } from '../components/icons';
import { strings } from '../strings';
import styles from './AiSearchBar.module.css';

/** Placeholder until phase 9. Ctrl+K focuses it from anywhere. */
export function AiSearchBar() {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={styles.bar} role="search">
      <Sparkles size={18} aria-hidden="true" className={styles.icon} />
      <input
        ref={ref}
        type="search"
        className={`${styles.input} text-body`}
        placeholder={strings.search.placeholder}
        aria-label={strings.search.label}
        aria-keyshortcuts="Control+K"
      />
      <kbd className={`${styles.hint} text-small`}>{strings.search.shortcut}</kbd>
    </div>
  );
}
