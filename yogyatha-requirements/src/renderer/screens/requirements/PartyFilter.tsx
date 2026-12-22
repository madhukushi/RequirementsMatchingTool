import { useRef, type KeyboardEvent } from 'react';
import type { Party } from '../../../shared/types';
import { strings } from '../../strings';
import styles from '../../components/SegmentedSwitch.module.css';
import local from './RequirementsScreen.module.css';

export type PartyChoice = Party | 'all';
const choices: readonly PartyChoice[] = ['all', 'buyer', 'seller', 'builder'];

interface PartyFilterProps {
  value: PartyChoice;
  onChange: (value: PartyChoice) => void;
}

/** All, Buyers, Sellers, Builders. All is filled plum; a party is filled with its own colour (as the party switch is). */
export function PartyFilter({ value, onChange }: PartyFilterProps) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(e: KeyboardEvent, index: number) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = choices[(index + step + choices.length) % choices.length];
    if (next) {
      onChange(next);
      refs.current[next]?.focus();
    }
  }

  return (
    <div role="radiogroup" aria-label={strings.list.filterLabel} className={styles.group}>
      {choices.map((choice, i) => {
        const selected = choice === value;
        return (
          <button
            key={choice}
            ref={(el) => {
              refs.current[choice] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={`${styles.segment} ${local.partySegment} ${selected ? (choice === 'all' ? local.allOn : styles[choice]) : ''}`}
            onClick={() => onChange(choice)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {strings.list.parties[choice]}
          </button>
        );
      })}
    </div>
  );
}
