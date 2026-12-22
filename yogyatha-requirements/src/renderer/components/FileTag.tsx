import styles from './FileTag.module.css';

export type FileType = 'XLSX' | 'PDF' | 'DOCX' | 'PPTX' | 'MD';

export function FileTag({ type }: { type: FileType }) {
  return <span className={styles.tag}>{type}</span>;
}
