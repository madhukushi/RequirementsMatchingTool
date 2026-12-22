import { useRef, type KeyboardEvent } from 'react';
import { strings } from '../strings';
import type { Party } from './PartyTag';
import styles from './SegmentedSwitch.module.css';

const parties: readonly Party[] = ['buyer', 'seller', 'builder'];

interface SegmentedSwitchProps {
  value: Party;
  onChange: (party: Party) => void;
  label: string;
}

/** Party choice. The selected segment is filled with the party colour. Arrow keys move the choice. */
export function SegmentedSwitch({ value, onChange, label }: SegmentedSwitchProps) {
  const refs = useRef<Record<Party, HTMLButtonElement | null>>({ buyer: null, seller: null, builder: null });

  function onKeyDown(e: KeyboardEvent, index: number) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = parties[(index + step + parties.length) % parties.length];
    if (next) {
      onChange(next);
      refs.current[next]?.focus();
    }
  }

  return (
    <div role="radiogroup" aria-label={label} className={styles.group}>
      {parties.map((party, i) => {
        const selected = party === value;
        return (
          <button
            key={party}
            ref={(el) => {
              refs.current[party] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={`${styles.segment} ${selected ? styles[party] : ''}`}
            onClick={() => onChange(party)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {strings.party[party]}
          </button>
        );
      })}
    </div>
  );
}
