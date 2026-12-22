import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useVirtualRows } from '../hooks/useVirtualRows';
import styles from './Table.module.css';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Extra class for the cells in this column, for example to set a width. */
  className?: string;
  /** The header is read aloud but not drawn, for a column of icon buttons. */
  hideHeader?: boolean;
}

interface TableProps<T> {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  selectedKey?: string;
  onRowClick?: (row: T) => void;
  /** list = 58 px rows, admin = 42 px rows. */
  density?: 'list' | 'admin';
  caption: string;
  empty?: ReactNode;
  /**
   * Draws only the rows that are on screen, inside a scrolling card that fills the space it is given. Needs the
   * 58 px list rows. `onLastVisible` reports the last row on screen, for a "Showing 10 of 152" line.
   */
  virtual?: boolean;
  onLastVisible?: (index: number) => void;
}

const listRowHeight = 58; // --size-row-list, checked against the stylesheet in tests

/** Presentational table. With `virtual` it keeps 20,000 rows smooth by drawing only what is on screen. */
export function Table<T>({
  columns,
  rows,
  rowKey,
  selectedKey,
  onRowClick,
  density = 'list',
  caption,
  empty,
  virtual = false,
  onLastVisible,
}: TableProps<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLTableRowElement>(null);
  const bottom = useRef<HTMLTableRowElement>(null);
  const win = useVirtualRows(scroller, virtual ? rows.length : 0, listRowHeight);

  const start = virtual ? win.start : 0;
  const end = virtual ? win.end : rows.length;
  const lastVisible = win.lastVisible;

  // The two spacer rows stand in for the rows that are not drawn. Their height is set through the style object
  // (not a style attribute), which the strict content security policy allows.
  useLayoutEffect(() => {
    if (!virtual) return;
    top.current?.style.setProperty('height', `${start * listRowHeight}px`);
    bottom.current?.style.setProperty('height', `${Math.max(0, rows.length - end) * listRowHeight}px`);
  }, [virtual, start, end, rows.length]);

  useLayoutEffect(() => {
    if (virtual) onLastVisible?.(lastVisible);
  }, [virtual, lastVisible, onLastVisible]);

  const body = rows.slice(start, end).map((row, i) => {
    const key = rowKey(row);
    const selected = key === selectedKey;
    return (
      <tr
        key={key}
        aria-rowindex={virtual ? start + i + 2 : undefined}
        aria-selected={onRowClick ? selected : undefined}
        className={selected ? styles.selected : ''}
        tabIndex={onRowClick ? 0 : undefined}
        onClick={onRowClick ? () => onRowClick(row) : undefined}
        onKeyDown={
          onRowClick
            ? (e) => {
                if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row);
              }
            : undefined
        }
      >
        {columns.map((c) => (
          <td key={c.key} className={c.className}>
            {c.render(row)}
          </td>
        ))}
      </tr>
    );
  });

  return (
    <div className={`${styles.card} ${virtual ? styles.fill : ''}`}>
      <div
        ref={scroller}
        className={virtual ? styles.scroll : undefined}
        onScroll={virtual ? win.onScroll : undefined}
      >
        <table
          className={`${styles.table} ${density === 'admin' ? styles.admin : styles.list} ${virtual ? styles.virtual : ''}`}
          aria-rowcount={virtual ? rows.length + 1 : undefined}
        >
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr aria-rowindex={virtual ? 1 : undefined}>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`text-small-strong ${c.className ?? ''}`}>
                  {c.hideHeader ? <span className="visually-hidden">{c.header}</span> : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {virtual && (
              <tr ref={top} className={styles.spacer} aria-hidden="true">
                <td colSpan={columns.length} />
              </tr>
            )}
            {body}
            {virtual && (
              <tr ref={bottom} className={styles.spacer} aria-hidden="true">
                <td colSpan={columns.length} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && empty && <div className={styles.empty}>{empty}</div>}
    </div>
  );
}
