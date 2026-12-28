import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { Suggestion, SuggestResult } from '../../shared/ipc';
import { Field } from '../components/Field';
import { Check, ChevronDown, MapPin, Plus, Users, type LucideIcon } from '../components/icons';
import { strings } from '../strings';
import styles from './AutoMatchInput.module.css';

interface AutoMatchInputProps {
  /** The form row's label points at this id. */
  id?: string;
  listKey: string;
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
  label: string;
  placeholder?: string;
  error?: string;
  autoFocus?: boolean;
}

type Answer = { forText: string; result: SuggestResult };

const iconFor = (listKey: string): { field: LucideIcon; row: LucideIcon } =>
  listKey === 'areas'
    ? { field: MapPin, row: MapPin }
    : listKey === 'builders'
      ? { field: ChevronDown, row: Users }
      : { field: ChevronDown, row: Plus };

function countText(listKey: string, s: Suggestion): string {
  if (listKey === 'areas') return strings.form.recordsHere(s.count);
  if (listKey === 'builders') return strings.form.projects(s.count);
  return '';
}

const keepNote = (listKey: string) =>
  listKey === 'areas'
    ? strings.form.keepNewPlace
    : listKey === 'builders'
      ? strings.form.keepNotRegistered
      : strings.form.keepNewOption;

/**
 * A text field that suggests saved options as you type (Location and Builder).
 * Typing something that is not saved is allowed when the list says so. The text is kept as typed.
 */
export function AutoMatchInput({
  id: fieldId,
  listKey,
  value,
  onChange,
  onBlur,
  label,
  placeholder,
  error,
  autoFocus,
}: AutoMatchInputProps) {
  const id = useId();
  const listId = `${id}-list`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typedRef = useRef(false); // true once the person has typed in this field, so the list opens only then
  const text = value.trim();

  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void window.api.lists.suggest({ listKey, text, limit: 8 }).then((res) => {
        if (!cancelled && res.ok) setAnswer({ forText: text, result: res.data });
      });
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text, listKey]);

  const current = answer && answer.forText === text ? answer.result : null;
  const suggestions = current?.suggestions ?? [];
  const showKeep = !!current && current.allowNew && !current.matched;
  const rowCount = suggestions.length + (showKeep ? 1 : 0);
  const listOpen = open && !!text && !!current;
  const icons = iconFor(listKey);

  function pick(index: number) {
    const s = suggestions[index];
    if (s) onChange(s.option.label);
    // The last row is "Keep as typed": the text stays as it is.
    typedRef.current = false;
    setOpen(false);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rowCount) return;
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + rowCount) % rowCount);
    } else if (e.key === 'Enter' && listOpen && rowCount) {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape' && listOpen) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }

  const projects =
    current?.matched && Array.isArray(current.matched.meta['projects'])
      ? current.matched.meta['projects'].length
      : 0;
  const helper = !current
    ? null
    : current.matched
      ? listKey === 'areas'
        ? { tone: 'good', text: strings.form.locationMatched }
        : listKey === 'builders'
          ? { tone: 'good', text: strings.form.builderRegistered(projects) }
          : null
      : listKey === 'builders'
        ? { tone: 'warn', text: strings.form.builderNew }
        : null;

  return (
    <div className={styles.wrap}>
      <Field
        {...(fieldId ? { id: fieldId } : {})}
        label={label}
        value={value}
        icon={icons.field}
        placeholder={placeholder}
        error={error}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={listOpen}
        aria-controls={listOpen ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={listOpen && rowCount ? `${id}-opt-${active}` : undefined}
        onChange={(e) => {
          typedRef.current = true;
          setActive(0);
          setOpen(true);
          onChange(e.target.value);
        }}
        onFocus={() => {
          if (typedRef.current) setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          onBlur?.();
        }}
        onKeyDown={onKeyDown}
      />

      {listOpen && (
        <ul id={listId} role="listbox" aria-label={strings.form.suggestionsLabel} className={styles.list}>
          {suggestions.map((s, i) => {
            const Icon = icons.row;
            return (
              <li
                key={s.option.id}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                className={`${styles.row} ${i === active ? styles.active : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(i);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <Icon size={18} aria-hidden="true" className={styles.rowIcon} />
                <span className={`${styles.rowLabel} text-body-strong`}>{s.option.label}</span>
                <span className={`${styles.rowNote} text-small`}>{countText(listKey, s)}</span>
              </li>
            );
          })}
          {showKeep && (
            <li
              id={`${id}-opt-${suggestions.length}`}
              role="option"
              aria-selected={active === suggestions.length}
              className={`${styles.row} ${styles.keep} ${active === suggestions.length ? styles.active : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(suggestions.length);
              }}
              onMouseEnter={() => setActive(suggestions.length)}
            >
              <Plus size={18} aria-hidden="true" className={styles.rowIcon} />
              <span className={`${styles.rowLabel} text-body-strong`}>{strings.form.keepAsTyped(text)}</span>
              <span className={`${styles.rowNote} text-small`}>{keepNote(listKey)}</span>
            </li>
          )}
          {rowCount === 0 && (
            <li className={`${styles.empty} text-small`} role="presentation">
              {strings.form.noMatches}
            </li>
          )}
        </ul>
      )}

      {helper && !error && (
        <p className={`${styles.helper} ${helper.tone === 'good' ? styles.good : styles.warn} text-small`}>
          {helper.tone === 'good' && <Check size={14} aria-hidden="true" />}
          {helper.text}
        </p>
      )}
    </div>
  );
}
