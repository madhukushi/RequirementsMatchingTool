import { Check, Plus } from './icons';
import styles from './Chip.module.css';

interface ChipProps {
  label: string;
  selected: boolean;
  onToggle: (selected: boolean) => void;
  disabled?: boolean;
}

export function Chip({ label, selected, onToggle, disabled }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      className={`${styles.chip} ${selected ? styles.selected : ''}`}
      onClick={() => onToggle(!selected)}
    >
      {selected ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
      {label}
    </button>
  );
}
