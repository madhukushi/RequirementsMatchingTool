import { useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Copy } from '../../components/icons';
import { strings } from '../../strings';
import styles from './FilesSyncScreen.module.css';

const t = strings.files;

interface Props {
  open: boolean;
  sheetUrl: string | null;
  onClose: () => void;
}

/** "Add a computer": the steps to follow on the other computer, and the link to paste there. */
export function AddComputerDialog({ open, sheetUrl, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!sheetUrl) return;
    await navigator.clipboard.writeText(sheetUrl);
    setCopied(true);
  }

  return (
    <Dialog
      open={open}
      title={t.addTitle}
      onClose={() => {
        setCopied(false);
        onClose();
      }}
      closeLabel={strings.common.close}
      actions={
        <Button variant="secondary" onClick={onClose}>
          {strings.common.close}
        </Button>
      }
    >
      <p>{t.addIntro}</p>
      <ol className={styles.steps}>
        {t.addSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="text-small">{t.addShare}</p>
      {sheetUrl ? (
        <div className={styles.linkRow}>
          <label htmlFor="sheet-url" className="text-small-strong">
            {t.sheetLink}
          </label>
          <div className={styles.linkBox}>
            <input
              id="sheet-url"
              className={styles.linkInput}
              readOnly
              value={sheetUrl}
              onFocus={(e) => e.target.select()}
            />
            <Button variant="secondary" icon={Copy} onClick={() => void copy()}>
              {copied ? t.copied : t.copy}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-small">{t.noLink}</p>
      )}
    </Dialog>
  );
}
