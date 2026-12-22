import { Check, Plus } from './icons';
import styles from './Chip.module.css';

interface ChipProps {
  label: string;
  selected: boolean;
  onToggle: (selected: boolean) => void;
}

export function Chip({ label, selected, onToggle }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`${styles.chip} ${selected ? styles.selected : ''}`}
      onClick={() => onToggle(!selected)}
    >
      {selected ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
      {label}
    </button>
  );
}
