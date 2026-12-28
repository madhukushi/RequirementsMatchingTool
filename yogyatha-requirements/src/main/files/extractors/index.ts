import type { IndexedExtension } from '../../../shared/files';
import { extractDocx } from './docx';
import { extractPdf } from './pdf';
import { extractPptx } from './pptx';
import { extractText } from './text';
import type { Extracted } from './types';
import { extractXlsx } from './xlsx';

export type { Extracted, SheetRows, TextPart } from './types';

/** Reads the text of one file. Throws when the file is damaged or locked. */
export function extract(path: string, ext: IndexedExtension): Promise<Extracted> {
  switch (ext) {
    case 'pdf':
      return extractPdf(path);
    case 'docx':
      return extractDocx(path);
    case 'xlsx':
      return extractXlsx(path);
    case 'pptx':
      return extractPptx(path);
    case 'md':
      return extractText(path, true);
    case 'txt':
      return extractText(path, false);
  }
}
