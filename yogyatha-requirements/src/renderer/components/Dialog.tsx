import { useEffect, useRef, type ReactNode } from 'react';
import styles from './Dialog.module.css';

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons, right aligned. */
  actions: ReactNode;
}

/** Uses the native dialog element: it traps focus, closes on Esc and makes the page behind inert. */
export function Dialog({ open, title, onClose, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby="dialog-title" onClose={onClose}>
      <h2 id="dialog-title" className="text-heading">
        {title}
      </h2>
      <div className={`${styles.body} text-body`}>{children}</div>
      <div className={styles.actions}>{actions}</div>
    </dialog>
  );
}
