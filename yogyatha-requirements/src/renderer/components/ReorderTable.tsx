import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { GripVertical, Lock } from './icons';
import type { Column } from './Table';
import tableStyles from './Table.module.css';
import styles from './ReorderTable.module.css';

interface ReorderTableProps<T> {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  selectedKey?: string;
  onRowClick?: (row: T) => void;
  caption: string;
  empty?: ReactNode;
  /** Header of the first column, which holds the drag handle. Read aloud, not drawn. */
  orderHeader: string;
  /** Moves the row with key `from` to where the row with key `to` is. */
  onMove: (from: string, to: string) => void;
  /** Locked rows show a lock instead of a handle and cannot be moved or dropped on. */
  isLocked?: (row: T) => boolean;
  moveLabel: (row: T) => string;
  lockedLabel: (row: T) => string;
  /** Inside the card, under the rows (for example "Add a field"). */
  footer?: ReactNode;
  /** No border of its own, for a table that sits inside a card. */
  bare?: boolean;
}

/**
 * The 42 px admin table with rows that can be dragged by their handle. The handle also takes the up and down arrow
 * keys, so the order can be changed without a mouse. Locked rows stay where they are.
 */
export function ReorderTable<T>({
  columns,
  rows,
  rowKey,
  selectedKey,
  onRowClick,
  caption,
  empty,
  orderHeader,
  onMove,
  isLocked,
  moveLabel,
  lockedLabel,
  footer,
  bare,
}: ReorderTableProps<T>) {
  // A small distance before a drag starts, so a click on the handle is not mistaken for a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const table = useRef<HTMLTableElement>(null);
  const refocus = useRef<string | null>(null);

  // Moving a row re-inserts it in the page, which drops focus. Give it back to the handle that was used.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    const key = refocus.current;
    refocus.current = null;
    const handles = table.current?.querySelectorAll<HTMLElement>('[data-handle]') ?? [];
    for (const h of handles) if (h.dataset['handle'] === key) h.focus();
  });

  const locked = (row: T) => isLocked?.(row) === true;

  function moveBy(row: T, step: -1 | 1) {
    const index = rows.indexOf(row);
    const target = rows[index + step];
    if (!target || locked(target)) return;
    refocus.current = rowKey(row);
    onMove(rowKey(row), rowKey(target));
  }

  return (
    <DndContext
      sensors={sensors}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
      }}
    >
      <div className={`${tableStyles.card} ${bare ? styles.bare : ''}`}>
        <table ref={table} className={`${tableStyles.table} ${tableStyles.admin}`}>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={styles.handleCell}>
                <span className="visually-hidden">{orderHeader}</span>
              </th>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`text-small-strong ${c.className ?? ''}`}>
                  {c.hideHeader ? <span className="visually-hidden">{c.header}</span> : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row
                key={rowKey(row)}
                id={rowKey(row)}
                locked={locked(row)}
                selected={rowKey(row) === selectedKey}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                handleLabel={locked(row) ? lockedLabel(row) : moveLabel(row)}
                onArrow={(step) => moveBy(row, step)}
              >
                {columns.map((c) => (
                  <td key={c.key} className={c.className}>
                    {c.render(row)}
                  </td>
                ))}
              </Row>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && empty && <div className={tableStyles.empty}>{empty}</div>}
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </DndContext>
  );
}

interface RowProps {
  id: string;
  locked: boolean;
  selected: boolean;
  onClick?: () => void;
  handleLabel: string;
  onArrow: (step: -1 | 1) => void;
  children: ReactNode;
}

function Row({ id, locked, selected, onClick, handleLabel, onArrow, children }: RowProps) {
  const { setNodeRef: setHandleRef, listeners, isDragging } = useDraggable({ id, disabled: locked });
  const { setNodeRef: setRowRef, isOver } = useDroppable({ id, disabled: locked });

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    onArrow(e.key === 'ArrowUp' ? -1 : 1);
  }

  const classes = [
    selected ? tableStyles.selected : '',
    isDragging ? styles.dragging : '',
    isOver && !isDragging ? styles.over : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <tr ref={setRowRef} className={classes} aria-selected={onClick ? selected : undefined} onClick={onClick}>
      <td className={styles.handleCell}>
        {locked ? (
          <span className={styles.lock} role="img" aria-label={handleLabel}>
            <Lock size={16} aria-hidden="true" />
          </span>
        ) : (
          <button
            type="button"
            ref={setHandleRef}
            className={styles.handle}
            aria-label={handleLabel}
            data-handle={id}
            onKeyDown={onKeyDown}
            onClick={(e) => e.stopPropagation()}
            {...listeners}
          >
            <GripVertical size={16} aria-hidden="true" />
          </button>
        )}
      </td>
      {children}
    </tr>
  );
}
