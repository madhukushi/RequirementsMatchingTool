import { useEffect, useMemo, useState } from 'react';
import { importTargets, missingRequired, type ImportMapping } from '../../../shared/importExport';
import type { ImportFileInfo, ImportOutcome, ImportPreview } from '../../../shared/ipc';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { SelectField } from '../../components/SelectField';
import { strings } from '../../strings';
import styles from './ImportDialog.module.css';

interface ImportDialogProps {
  /** The file the person picked. The dialog is open while this is set. */
  file: ImportFileInfo | null;
  onClose: () => void;
  /** Called when the import has added records, so the list reloads. */
  onImported: () => void;
}

/**
 * Import from Excel, after the file is picked: match columns, see how many rows are ready, import, then save the rows
 * that were rejected. No Figma design for this dialog: it is built from the existing Dialog, Select and Button.
 */
export function ImportDialog(props: ImportDialogProps) {
  // One fresh set of choices for every file.
  return props.file ? <ImportBody key={props.file.importId} {...props} file={props.file} /> : null;
}

function ImportBody({ file, onClose, onImported }: ImportDialogProps & { file: ImportFileInfo }) {
  const [mapping, setMapping] = useState<ImportMapping>(file.suggested);
  const [checked, setChecked] = useState<{ for: ImportMapping; result: ImportPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [message, setMessage] = useState('');
  const importId = file.importId;

  // Check the rows again whenever the person changes a column. The result is only used for the mapping it was made for.
  useEffect(() => {
    if (outcome) return undefined;
    let active = true;
    void window.api.excel.previewImport({ importId, mapping }).then((res) => {
      if (!active) return;
      if (res.ok) setChecked({ for: mapping, result: res.data });
      else setMessage(res.message);
    });
    return () => {
      active = false;
    };
  }, [importId, mapping, outcome]);
  const preview = checked?.for === mapping ? checked.result : null;

  const headerOptions = useMemo(() => file.headers.map((h, i) => ({ value: String(i), label: h })), [file]);
  const missing = missingRequired(mapping);

  async function run() {
    setBusy(true);
    setMessage('');
    const res = await window.api.excel.runImport({ importId, mapping });
    setBusy(false);
    if (!res.ok) {
      setMessage(strings.import.importFailed);
      return;
    }
    setOutcome(res.data);
    if (res.data.created > 0) onImported();
  }

  async function saveRejected() {
    setMessage('');
    const res = await window.api.excel.saveImportErrors(importId);
    if (!res.ok) setMessage(strings.import.saveFailed);
    else if (res.data) setMessage(strings.import.rejectedSaved(res.data.count));
  }

  const ready = preview?.valid ?? 0;

  return (
    <Dialog
      open
      title={outcome ? strings.import.doneTitle : strings.import.title}
      onClose={onClose}
      wide
      actions={
        outcome ? (
          <Button onClick={onClose}>{strings.import.close}</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {strings.common.cancel}
            </Button>
            <Button disabled={busy || missing.length > 0 || ready === 0} onClick={() => void run()}>
              {busy ? strings.import.importing : strings.import.doImport(ready)}
            </Button>
          </>
        )
      }
    >
      {outcome && (
        <div className={styles.stack}>
          <p role="status">{strings.import.done(outcome.created)}</p>
          {outcome.rejected > 0 && (
            <>
              <p>{strings.import.skipped(outcome.rejected)}</p>
              <div>
                <Button variant="secondary" onClick={() => void saveRejected()}>
                  {strings.import.saveRejected}
                </Button>
              </div>
            </>
          )}
          {message && <p role="status">{message}</p>}
        </div>
      )}

      {!outcome && (
        <div className={styles.stack}>
          <p className={`${styles.file} text-small-strong`}>
            {strings.import.fileLine(file.fileName, file.rowCount)}
          </p>
          <p>{strings.import.mapIntro}</p>
          <div className={styles.grid}>
            {importTargets.map((t) => {
              const at = mapping[t.key];
              const example = at >= 0 ? file.sample.find((r) => (r[at] ?? '') !== '')?.[at] : undefined;
              const label = strings.import.targets[t.key];
              return (
                <div key={t.key} className={styles.mapRow}>
                  <span className={styles.target}>
                    {label}
                    {t.required && (
                      <span className={`${styles.req} text-small`}>{strings.import.required}</span>
                    )}
                  </span>
                  <SelectField
                    label={label}
                    placeholder={strings.import.notInFile}
                    options={headerOptions}
                    value={at >= 0 ? String(at) : ''}
                    onChange={(e) => {
                      const value = e.target.value === '' ? -1 : Number(e.target.value);
                      setMapping({ ...mapping, [t.key]: value });
                    }}
                  />
                  <span className={`${styles.example} text-small`}>
                    {example ? strings.import.example(example) : ''}
                  </span>
                </div>
              );
            })}
          </div>

          {missing.length > 0 ? (
            <p role="alert">
              {strings.import.missing(missing.map((k) => strings.import.targets[k]).join(', '))}
            </p>
          ) : !preview ? (
            <p role="status">{strings.import.checking}</p>
          ) : (
            <div role="status" className={styles.stack}>
              <p>{strings.import.ready(preview.valid)}</p>
              {preview.rejected > 0 && (
                <>
                  <p>{strings.import.problems(preview.rejected)}</p>
                  <ul className={styles.problems}>
                    {preview.problems.map((p) => (
                      <li key={p.row} className="text-small">
                        {strings.import.problemLine(p.row, p.reason)}
                      </li>
                    ))}
                  </ul>
                  {preview.rejected > preview.problems.length && (
                    <p className="text-small">{strings.import.moreProblems}</p>
                  )}
                </>
              )}
            </div>
          )}
          {message && <p role="alert">{message}</p>}
        </div>
      )}
    </Dialog>
  );
}
