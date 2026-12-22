import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Trash2 } from '../../components/icons';
import { strings } from '../../strings';

export interface DeleteTarget {
  id: string;
  name: string;
}

interface DeleteRequirementDialogProps {
  target: DeleteTarget | null;
  onClose: () => void;
  /** Called after the record is deleted, with the target. */
  onDeleted: (target: DeleteTarget) => void;
}

/** Screen 8. Says what the delete takes with it, then soft-deletes the record. An admin can restore it for 30 days. */
export function DeleteRequirementDialog(props: DeleteRequirementDialogProps) {
  // Mounted only while there is something to delete, so every opening starts clean.
  return props.target ? <DeleteBody key={props.target.id} {...props} target={props.target} /> : null;
}

function DeleteBody({ target, onClose, onDeleted }: DeleteRequirementDialogProps & { target: DeleteTarget }) {
  const [counts, setCounts] = useState<{ photos: number; notes: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = target.id;

  useEffect(() => {
    let active = true;
    void window.api.requirements.relatedCounts(id).then((res) => {
      if (active) setCounts(res.ok ? res.data : { photos: 0, notes: 0 });
    });
    return () => {
      active = false;
    };
  }, [id]);

  async function confirm() {
    setBusy(true);
    const res = await window.api.requirements.softDelete(target.id);
    setBusy(false);
    if (!res.ok) {
      setError(res.code === 'NOT_FOUND' ? res.message : strings.list.deleteFailed);
      return;
    }
    onDeleted(target);
  }

  return (
    <Dialog
      open
      title={strings.delete.title(target.name)}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {strings.delete.keep}
          </Button>
          <Button
            variant="danger"
            icon={Trash2}
            disabled={busy || counts === null}
            onClick={() => void confirm()}
          >
            {strings.delete.confirm}
          </Button>
        </>
      }
    >
      <p>{counts ? strings.delete.body(counts.photos, counts.notes) : strings.delete.body(0, 0)}</p>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
