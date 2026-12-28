import { useState } from 'react';
import type { FileValue } from '../../shared/attachments';
import type { IpcResult } from '../../shared/ipc';
import { Button } from '../components/Button';
import { FileTag, type FileType } from '../components/FileTag';
import { Eye, Paperclip } from '../components/icons';
import { strings } from '../strings';
import type { FieldValue } from './formModel';
import styles from './FormRenderer.module.css';

/** How a File field picks and opens its file. Without it (the admin preview) the buttons are off. */
export interface FileActions {
  choose: () => Promise<IpcResult<FileValue | null>>;
  open: (fileId: string) => Promise<IpcResult<null>>;
}

interface FileRowProps {
  id: string;
  label: string;
  value: FieldValue;
  error?: string;
  files?: FileActions;
  onChange: (value: FieldValue) => void;
}

/** One file with its type tag, View and Replace (screen 1C, the Brochure). */
export function FileRow({ id, label, value, error, files, onChange }: FileRowProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const t = strings.form;
  const file = typeof value === 'object' && !Array.isArray(value) ? value : undefined;

  async function run(work: (f: FileActions) => Promise<IpcResult<unknown>>) {
    if (!files) return;
    setBusy(true);
    setProblem('');
    const res = await work(files);
    if (!res.ok) setProblem(res.message || t.fileFailed);
    setBusy(false);
  }
  const choose = () =>
    run(async (f) => {
      const res = await f.choose();
      if (res.ok && res.data) onChange(res.data);
      return res;
    });
  const view = () => {
    const fileId = file?.id;
    if (fileId) void run((f) => f.open(fileId));
    else setProblem(t.fileMissing); // sample records name a file that does not exist
  };

  const off = !files || busy;
  const pick = file ? t.fileReplace : t.fileAdd;
  const message = problem || error;
  return (
    <div>
      <div className={styles.fileRow}>
        {file ? (
          <>
            <FileTag type={file.type as FileType} />
            <span className={`${styles.fileName} text-body`} title={file.name}>
              {file.name}
            </span>
            <Button
              variant="quiet"
              icon={Eye}
              disabled={off}
              aria-label={t.fileFor(t.fileView, label)}
              onClick={view}
            >
              {t.fileView}
            </Button>
          </>
        ) : (
          <span className={`${styles.fileName} ${styles.muted} text-body`}>{t.noFile}</span>
        )}
        <Button
          id={id}
          variant="secondary"
          icon={Paperclip}
          disabled={off}
          aria-label={t.fileFor(pick, label)}
          aria-describedby={message ? `${id}-error` : undefined}
          onClick={() => void choose()}
        >
          {pick}
        </Button>
      </div>
      {message && (
        <p id={`${id}-error`} className={`${styles.error} text-small`} role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
