import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { ImagePlus, Pencil, Trash2 } from '../../components/icons';
import { strings } from '../../strings';
import { PhotoImage } from './PhotoImage';
import type { PhotosControl } from './usePhotos';
import styles from './Photos.module.css';

interface PhotoViewerProps {
  photos: PhotosControl;
  name: string;
  /** The photo to open on. null keeps the viewer closed. */
  startId: string | null;
  onClose: () => void;
}

/** Moves `from` to the place where `to` is. */
function moved(order: string[], from: string, to: string): string[] {
  const next = order.filter((id) => id !== from);
  const at = order.indexOf(to);
  next.splice(at < 0 ? next.length : at, 0, from);
  return next;
}

/**
 * Screen 9: the large photo, a row of thumbnails, and Delete, Replace and Add photos. Thumbnails can be dragged into a
 * new order, or moved with Alt and the arrow keys.
 */
export function PhotoViewer({ photos, name, startId, onClose }: PhotoViewerProps) {
  // The photo the person clicked inside the viewer. It only counts for the opening it was clicked in.
  const [chosen, setChosen] = useState<{ from: string; id: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [announce, setAnnounce] = useState('');
  const strip = useRef<HTMLDivElement>(null);
  const refocus = useRef<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const { items } = photos;
  const wanted = chosen && chosen.from === startId ? chosen.id : startId;
  const index = Math.max(
    0,
    items.findIndex((p) => p.id === wanted),
  );
  const current = items[index];

  // Reordering re-inserts the thumbnails, which drops focus. Give it back to the one that was moved.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    const id = refocus.current;
    refocus.current = null;
    strip.current?.querySelector<HTMLElement>(`[data-photo="${id}"]`)?.focus();
  });

  // A long strip scrolls. Keep the photo that is showing in view.
  const showing = current?.id;
  useLayoutEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [showing]);

  const close = () => {
    setChosen(null);
    setAnnounce('');
    photos.clearMessage();
    onClose();
  };

  const select = (id: string) => startId && setChosen({ from: startId, id });

  const move = (from: string, to: string) => {
    const order = moved(
      items.map((p) => p.id),
      from,
      to,
    );
    void photos.reorder(order);
    setAnnounce(strings.photos.moved(order.indexOf(from) + 1, order.length));
  };

  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const at = items.findIndex((p) => p.id === id);
    const target = items[at + (e.key === 'ArrowLeft' ? -1 : 1)];
    if (!target) return;
    refocus.current = e.altKey ? id : target.id;
    if (e.altKey) move(id, target.id);
    else select(target.id);
  };

  if (startId === null) return null;

  return (
    <>
      <Dialog
        open
        wide
        title={strings.photos.viewerTitle(name)}
        closeLabel={strings.photos.close}
        onClose={close}
        actions={
          <div className={styles.bar}>
            <DndContext
              sensors={sensors}
              onDragEnd={({ active, over }) => {
                if (over && active.id !== over.id) move(String(active.id), String(over.id));
              }}
            >
              <div ref={strip} className={styles.strip} role="group" aria-label={strings.photos.moveHelp}>
                {items.map((p, i) => (
                  <StripThumb
                    key={p.id}
                    id={p.id}
                    caption={p.caption}
                    selected={p.id === current?.id}
                    label={strings.photos.selected(i + 1)}
                    onSelect={() => select(p.id)}
                    onKeyDown={(e) => onKey(e, p.id)}
                  />
                ))}
              </div>
            </DndContext>
            <div className={styles.info}>
              <span className="text-body-strong">{current?.caption || strings.photos.noCaption}</span>
              <span className={`${styles.muted} text-small`}>
                {strings.photos.position(index + 1, items.length)}
              </span>
            </div>
            <Button variant="quiet" icon={Trash2} disabled={!current} onClick={() => setDeleting(true)}>
              {strings.photos.delete}
            </Button>
            <Button
              variant="secondary"
              icon={Pencil}
              disabled={!current || photos.busy}
              onClick={() => current && void photos.replaceWithDialog(current.id)}
            >
              {strings.photos.replace}
            </Button>
            <Button icon={ImagePlus} disabled={photos.busy} onClick={() => void photos.choose()}>
              {strings.photos.add}
            </Button>
          </div>
        }
      >
        <div className={styles.stage}>
          {current && <PhotoImage key={current.id} id={current.id} kind="view" alt={current.caption} />}
        </div>
        {photos.message && (
          <p className={`${styles.message} text-small`} role="status">
            {photos.message}
          </p>
        )}
        <span className="visually-hidden" role="status" aria-live="polite">
          {announce}
        </span>
      </Dialog>

      {/* No Figma design for this confirmation. Built from the Dialog component. */}
      <Dialog
        open={deleting}
        title={strings.photos.deleteTitle}
        onClose={() => setDeleting(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              {strings.common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setDeleting(false);
                if (!current) return;
                // The last photo takes the viewer with it. Otherwise it moves to the next.
                if (items.length === 1) close();
                else select((items[index + 1] ?? items[index - 1])?.id ?? current.id);
                void photos.remove(current.id);
              }}
            >
              {strings.photos.delete}
            </Button>
          </>
        }
      >
        {strings.photos.deleteBody}
      </Dialog>
    </>
  );
}

interface StripThumbProps {
  id: string;
  caption: string;
  selected: boolean;
  label: string;
  onSelect: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

function StripThumb({ id, caption, selected, label, onSelect, onKeyDown }: StripThumbProps) {
  const { setNodeRef: dragRef, listeners, isDragging } = useDraggable({ id });
  const { setNodeRef: dropRef, isOver } = useDroppable({ id });
  return (
    <div ref={dropRef} className={`${styles.stripItem} ${isOver ? styles.stripOver : ''}`}>
      <button
        ref={dragRef}
        type="button"
        data-photo={id}
        className={`${styles.stripThumb} ${selected ? styles.stripSelected : ''} ${isDragging ? styles.stripDragging : ''}`}
        aria-label={`${label}${caption ? `: ${caption}` : ''}`}
        aria-pressed={selected}
        onClick={onSelect}
        onKeyDown={onKeyDown}
        {...listeners}
      >
        <PhotoImage id={id} kind="thumb" alt="" />
      </button>
    </div>
  );
}
