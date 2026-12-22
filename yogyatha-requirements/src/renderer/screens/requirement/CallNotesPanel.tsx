import { useState } from 'react';
import type { Party } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { PartyTag } from '../../components/PartyTag';
import { SelectField } from '../../components/SelectField';
import { TextArea } from '../../components/TextArea';
import { Pencil, Trash2 } from '../../components/icons';
import { strings } from '../../strings';
import { shortDate, shortTime } from './formatting';
import styles from './CallNotesPanel.module.css';

/** One note as the panel shows it. A note on a record that is not saved yet has no id in the shared database. */
export interface NoteView {
  key: string;
  callWith: Party;
  body: string;
  notedAt: string;
  by: string;
}

interface CallNotesPanelProps {
  notes: NoteView[];
  defaultCallWith: Party;
  /** The note list could not be loaded. */
  loadError?: string;
  /** Notes are kept on this PC until the record is shared. */
  pending: boolean;
  onAdd: (callWith: Party, body: string) => Promise<string | null>;
  onEdit: (key: string, body: string) => Promise<string | null>;
  onDelete: (key: string) => Promise<string | null>;
}

const callWithOptions = (['buyer', 'seller', 'builder'] as const).map((p) => ({
  value: p,
  label: strings.party[p],
}));

export function CallNotesPanel({
  notes,
  defaultCallWith,
  loadError,
  pending,
  onAdd,
  onEdit,
  onDelete,
}: CallNotesPanelProps) {
  const [body, setBody] = useState('');
  const [callWith, setCallWith] = useState<Party | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: string; body: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const chosen = callWith ?? defaultCallWith;

  async function add() {
    if (!body.trim()) return;
    const err = await onAdd(chosen, body.trim());
    setProblem(err);
    if (!err) setBody('');
  }

  async function saveEdit() {
    if (!editing || !editing.body.trim()) return;
    const err = await onEdit(editing.key, editing.body.trim());
    setProblem(err);
    if (!err) setEditing(null);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const err = await onDelete(deleting);
    setProblem(err);
    setDeleting(null);
  }

  return (
    <section className={styles.panel} aria-labelledby="call-notes-title">
      <h2 id="call-notes-title" className="text-heading">
        {strings.notes.title}
      </h2>

      <div className={styles.compose}>
        <TextArea
          className={styles.composeText}
          label={strings.notes.placeholder}
          placeholder={strings.notes.placeholder}
          value={body}
          rows={1}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className={styles.composeRow}>
          <span className="text-small">{strings.notes.callWith}</span>
          <SelectField
            label={strings.notes.callWith}
            value={chosen}
            options={callWithOptions}
            className={styles.callWith}
            onChange={(e) => setCallWith(e.target.value as Party)}
          />
          <Button className={styles.add} disabled={!body.trim()} onClick={() => void add()}>
            {strings.notes.add}
          </Button>
        </div>
      </div>

      {pending && <p className={`${styles.hint} text-small`}>{strings.notes.pendingHint}</p>}
      {(problem || loadError) && (
        <p className={`${styles.problem} text-small`} role="alert">
          {problem ?? loadError}
        </p>
      )}

      {notes.length === 0 && !loadError ? (
        <p className={`${styles.empty} text-body`}>{strings.notes.empty}</p>
      ) : (
        <ul className={styles.list}>
          {notes.map((n) => (
            <li key={n.key} className={styles.note}>
              <div className={styles.noteHead}>
                <PartyTag party={n.callWith} />
                <span className={`${styles.meta} text-small`}>
                  {strings.notes.when(shortDate(n.notedAt), shortTime(n.notedAt), n.by)}
                </span>
                <span className={styles.noteActions}>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={strings.notes.edit}
                    onClick={() => setEditing({ key: n.key, body: n.body })}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={strings.notes.delete}
                    onClick={() => setDeleting(n.key)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </span>
              </div>
              {editing?.key === n.key ? (
                <div className={styles.edit}>
                  <TextArea
                    label={strings.notes.edit}
                    value={editing.body}
                    onChange={(e) => setEditing({ key: n.key, body: e.target.value })}
                    autoFocus
                  />
                  <div className={styles.editButtons}>
                    <Button variant="secondary" onClick={() => setEditing(null)}>
                      {strings.common.cancel}
                    </Button>
                    <Button disabled={!editing.body.trim()} onClick={() => void saveEdit()}>
                      {strings.notes.save}
                    </Button>
                  </div>
                </div>
              ) : (
                <p className={`${styles.body} text-body`}>{n.body}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* No Figma design for this confirmation. Built from the Dialog component. */}
      <Dialog
        open={deleting !== null}
        title={strings.notes.deleteTitle}
        onClose={() => setDeleting(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {strings.common.cancel}
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()}>
              {strings.notes.delete}
            </Button>
          </>
        }
      >
        {strings.notes.deleteBody}
      </Dialog>
    </section>
  );
}
