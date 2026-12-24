import { useState, type DragEvent } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { Eye, ImagePlus, Pencil, Trash2 } from '../../components/icons';
import { strings } from '../../strings';
import { PhotoImage } from './PhotoImage';
import { PhotoViewer } from './PhotoViewer';
import type { PhotoItem, PhotosControl } from './usePhotos';
import styles from './Photos.module.css';

interface PhotosPanelProps {
  photos: PhotosControl;
  /** Whose photos these are, for the viewer's title. */
  name: string;
}

/** True when a drag carries files, so a dragged piece of text does not light up the drop box. */
const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

/**
 * The Photos row of the form (screens 1A, 1B, 1C and 7): up to two thumbnails with a caption, edit and delete icons,
 * the dashed drop box, and the Add photos and View photos buttons. The viewer (screen 9) opens from here.
 */
export function PhotosPanel({ photos, name }: PhotosPanelProps) {
  const [viewing, setViewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<PhotoItem | null>(null);
  const [deleting, setDeleting] = useState<PhotoItem | null>(null);
  const [over, setOver] = useState(false);
  const shown = photos.items.slice(0, 2);

  const openViewer = (id: string | null) => {
    photos.clearMessage();
    setViewing(id);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void photos.drop(Array.from(e.dataTransfer.files));
  };

  return (
    <div className={styles.panel}>
      <div className={styles.row}>
        <div
          className={`${styles.tiles} ${over ? styles.over : ''}`}
          onDragOver={(e) => {
            if (!carriesFiles(e)) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          data-testid="photo-drop"
        >
          {shown.map((p) => (
            <div key={p.id} className={styles.tile}>
              <button
                type="button"
                className={styles.thumb}
                aria-label={strings.photos.thumbLabel(p.caption)}
                onClick={() => openViewer(p.id)}
              >
                <PhotoImage id={p.id} kind="thumb" alt={p.caption} />
              </button>
              <div className={styles.captionRow}>
                <span className={`${styles.caption} text-small`}>{p.caption}</span>
                <button
                  type="button"
                  className={styles.icon}
                  aria-label={strings.photos.editPhoto(p.caption)}
                  onClick={() => setEditing(p)}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`${styles.icon} ${styles.danger}`}
                  aria-label={strings.photos.deletePhoto(p.caption)}
                  onClick={() => setDeleting(p)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
              {/* No Figma design for the upload state. It is a small line under the caption. */}
              {p.status === 'waiting' && (
                <span className={`${styles.state} text-small`} role="status">
                  {strings.photos.waiting}
                </span>
              )}
              {p.status === 'failed' && (
                <span className={`${styles.state} ${styles.stateFailed} text-small`} role="alert">
                  {strings.photos.failed}{' '}
                  <button type="button" className={styles.link} onClick={() => void photos.retry()}>
                    {strings.photos.retry}
                  </button>
                </span>
              )}
            </div>
          ))}
          {shown.length < 2 && (
            <div className={styles.drop}>
              <ImagePlus size={22} aria-hidden="true" />
              <span className="text-body">{strings.form.photosDrop}</span>
            </div>
          )}
        </div>
        <div className={styles.buttons}>
          <Button
            variant="secondary"
            icon={ImagePlus}
            disabled={photos.busy}
            onClick={() => void photos.choose()}
          >
            {strings.form.addPhotos}
          </Button>
          <Button
            variant="secondary"
            icon={Eye}
            disabled={photos.items.length === 0}
            onClick={() => openViewer(photos.items[0]?.id ?? null)}
          >
            {strings.form.viewPhotos}
          </Button>
        </div>
      </div>
      {photos.message && (
        <p className={`${styles.message} text-small`} role="status">
          {photos.message}
        </p>
      )}

      <PhotoViewer photos={photos} name={name} startId={viewing} onClose={() => setViewing(null)} />

      {/* No Figma design for this small dialog. It is built from the Dialog component. */}
      <EditDialog item={editing} photos={photos} onClose={() => setEditing(null)} />

      {/* No Figma design for this confirmation. Built from the Dialog component. */}
      <Dialog
        open={deleting !== null}
        title={strings.photos.deleteTitle}
        onClose={() => setDeleting(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {strings.common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const gone = deleting;
                setDeleting(null);
                if (gone) void photos.remove(gone.id);
              }}
            >
              {strings.photos.delete}
            </Button>
          </>
        }
      >
        {strings.photos.deleteBody}
      </Dialog>
    </div>
  );
}

function EditDialog({
  item,
  photos,
  onClose,
}: {
  item: PhotoItem | null;
  photos: PhotosControl;
  onClose: () => void;
}) {
  // The text typed so far is kept with the photo it belongs to, so opening another photo starts from its own caption.
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const text = item ? (draft?.id === item.id ? draft.text : item.caption) : '';

  const save = async () => {
    if (!item) return;
    if (await photos.setCaption(item.id, text.trim())) onClose();
  };

  return (
    <Dialog
      open={item !== null}
      title={strings.photos.editTitle}
      onClose={onClose}
      actions={
        <>
          <Button
            variant="secondary"
            icon={Pencil}
            onClick={() => {
              const id = item?.id;
              onClose();
              if (id) void photos.replaceWithDialog(id);
            }}
          >
            {strings.photos.replacePhoto}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {strings.common.cancel}
          </Button>
          <Button onClick={() => void save()}>{strings.photos.save}</Button>
        </>
      }
    >
      <Field
        label={strings.photos.caption}
        value={text}
        maxLength={60}
        autoComplete="off"
        onChange={(e) => item && setDraft({ id: item.id, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save();
        }}
      />
    </Dialog>
  );
}
