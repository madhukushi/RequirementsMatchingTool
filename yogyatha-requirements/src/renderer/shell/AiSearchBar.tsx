import { useEffect, useRef, useState, type FormEvent } from 'react';
import { maxQuestionLength } from '../../shared/ask';
import { Sparkles } from '../components/icons';
import { strings } from '../strings';
import styles from './AiSearchBar.module.css';

/** On every screen. Ctrl+K focuses it from anywhere, and Enter asks on the Ask AI page. */
export function AiSearchBar({ onAsk }: { onAsk: (question: string) => void }) {
  const [text, setText] = useState('');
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onAsk(text.trim());
    setText('');
  };

  return (
    <form className={styles.bar} role="search" onSubmit={submit}>
      <Sparkles size={18} aria-hidden="true" className={styles.icon} />
      <input
        ref={ref}
        type="search"
        className={`${styles.input} text-body`}
        value={text}
        maxLength={maxQuestionLength}
        onChange={(e) => setText(e.target.value)}
        placeholder={strings.search.placeholder}
        aria-label={strings.search.label}
        aria-keyshortcuts="Control+K"
      />
      <kbd className={`${styles.hint} text-small`}>{strings.search.shortcut}</kbd>
    </form>
  );
}
