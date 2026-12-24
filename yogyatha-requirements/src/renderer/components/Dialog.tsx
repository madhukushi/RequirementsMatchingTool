import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from './icons';
import styles from './Dialog.module.css';

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons, right aligned. */
  actions: ReactNode;
  /** For dialogs that hold a list or a form. */
  wide?: boolean;
  /** Adds a close icon at the top right, with this as its accessible name. */
  closeLabel?: string;
}

/** Uses the native dialog element: it traps focus, closes on Esc and makes the page behind inert. */
export function Dialog({ open, title, onClose, children, actions, wide, closeLabel }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId(); // two dialogs can be on one screen, so each needs its own id

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={wide ? `${styles.dialog} ${styles.wide}` : styles.dialog}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <div className={styles.head}>
        <h2 id={titleId} className="text-heading">
          {title}
        </h2>
        {closeLabel && (
          <button type="button" className={styles.close} aria-label={closeLabel} onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={`${styles.body} text-body`}>{children}</div>
      <div className={styles.actions}>{actions}</div>
    </dialog>
  );
}
