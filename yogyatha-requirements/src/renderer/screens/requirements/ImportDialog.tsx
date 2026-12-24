import { useEffect, useMemo, useState } from 'react';
import { importTargets, missingRequired, type ImportMapping } from '../../../shared/importExport';
import type { ImportFileInfo, ImportOutcome, ImportPreview } from '../../../shared/ipc';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { SelectField } from '../../components/SelectField';
import { Toggle } from '../../components/Toggle';
import { strings } from '../../strings';
import styles from './ImportDialog.module.css';

interface ImportDialogProps {
  /** The file the person picked. The dialog is open while this is set. */
  file: ImportFileInfo | null;
  onClose: () => void;
  /** An admin can undo an import straight after it. */
  isAdmin: boolean;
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

/** From this many rows on, the person confirms the column choices before the import starts. */
const confirmFrom = 1000;

function ImportBody({ file, onClose, onImported, isAdmin }: ImportDialogProps & { file: ImportFileInfo }) {
  const [mapping, setMapping] = useState<ImportMapping>(file.suggested);
  const [checked, setChecked] = useState<{ for: ImportMapping; result: ImportPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [message, setMessage] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [undone, setUndone] = useState(false);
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
    const res = await window.api.excel.runImport({ importId, mapping, skipDuplicates });
    setBusy(false);
    if (!res.ok) {
      setMessage(strings.import.importFailed);
      return;
    }
    setOutcome(res.data);
    if (res.data.created > 0) onImported();
  }

  async function stop() {
    setStopping(true);
    await window.api.excel.cancelImport(importId);
  }

  async function undo() {
    setMessage('');
    const res = await window.api.requirements.undoImport(importId);
    if (!res.ok) {
      setMessage(strings.import.undoFailed);
      return;
    }
    setUndone(true);
    setMessage(strings.import.undone(res.data));
    onImported();
  }

  async function saveRejected() {
    setMessage('');
    const res = await window.api.excel.saveImportErrors(importId);
    if (!res.ok) setMessage(strings.import.saveFailed);
    else if (res.data) setMessage(strings.import.rejectedSaved(res.data.count));
  }

  const duplicates = preview?.duplicates ?? 0;
  const ready = (preview?.valid ?? 0) - (skipDuplicates ? duplicates : 0);
  const needsConfirm = ready >= confirmFrom && !confirmed;

  return (
    <Dialog
      open
      title={outcome ? strings.import.doneTitle : strings.import.title}
      onClose={onClose}
      wide
      actions={
        outcome ? (
          <>
            {isAdmin && outcome.created > 0 && (
              <Button variant="secondary" disabled={undone} onClick={() => void undo()}>
                {strings.import.undo}
              </Button>
            )}
            <Button onClick={onClose}>{strings.import.close}</Button>
          </>
        ) : busy ? (
          <Button variant="secondary" disabled={stopping} onClick={() => void stop()}>
            {stopping ? strings.import.stopping : strings.import.stop}
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {strings.common.cancel}
            </Button>
            <Button
              disabled={busy || missing.length > 0 || ready === 0 || needsConfirm}
              onClick={() => void run()}
            >
              {busy ? strings.import.importing : strings.import.doImport(ready)}
            </Button>
          </>
        )
      }
    >
      {outcome && (
        <div className={styles.stack}>
          <p role="status">{strings.import.done(outcome.created)}</p>
          {outcome.stopped && <p>{strings.import.stoppedNote(outcome.created)}</p>}
          {outcome.skipped > 0 && <p>{strings.import.skippedDuplicates(outcome.skipped)}</p>}
          {outcome.rejected + outcome.skipped > 0 && (
            <>
              <p>{strings.import.skipped(outcome.rejected + outcome.skipped)}</p>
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
              <p>{strings.import.ready(ready)}</p>
              {duplicates > 0 && (
                <>
                  <p>{strings.import.duplicates(duplicates)}</p>
                  <ul className={styles.problems}>
                    {preview.duplicateExamples.map((d) => (
                      <li key={d.row} className="text-small">
                        {strings.import.duplicateLine(d.row, d.name, d.number)}
                      </li>
                    ))}
                  </ul>
                  <div className={styles.confirm}>
                    <Toggle
                      checked={skipDuplicates}
                      onChange={setSkipDuplicates}
                      label={strings.import.skipDuplicates}
                    />
                    <span>{strings.import.skipDuplicates}</span>
                  </div>
                </>
              )}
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
          {ready >= confirmFrom && (
            <div className={styles.confirm}>
              <Toggle
                checked={confirmed}
                onChange={setConfirmed}
                label={strings.import.confirmLarge(ready)}
              />
              <span>{strings.import.confirmLarge(ready)}</span>
            </div>
          )}
          {message && <p role="alert">{message}</p>}
        </div>
      )}
    </Dialog>
  );
}
