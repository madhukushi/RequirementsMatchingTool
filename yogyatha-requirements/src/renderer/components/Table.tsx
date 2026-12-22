import type { ReactNode } from 'react';
import styles from './Table.module.css';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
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
}

/** Presentational table. Virtual scrolling arrives with TanStack Table in phase 4. */
export function Table<T>({
  columns,
  rows,
  rowKey,
  selectedKey,
  onRowClick,
  density = 'list',
  caption,
  empty,
}: TableProps<T>) {
  return (
    <div className={styles.card}>
      <table className={`${styles.table} ${density === 'admin' ? styles.admin : styles.list}`}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className="text-small-strong">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            const selected = key === selectedKey;
            return (
              <tr
                key={key}
                aria-selected={onRowClick ? selected : undefined}
                className={selected ? styles.selected : ''}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === 'Enter') onRowClick(row);
                      }
                    : undefined
                }
              >
                {columns.map((c) => (
                  <td key={c.key}>{c.render(row)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && empty && <div className={styles.empty}>{empty}</div>}
    </div>
  );
}
