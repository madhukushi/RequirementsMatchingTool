import { readFile } from 'node:fs/promises';
import type { Extracted, TextPart } from './types';

interface TextItem {
  str?: string;
  hasEOL?: boolean;
}

/**
 * Text per page. A file with pages but no text on any of them is a scan: it is marked `needsOcr` and skipped, as
 * version 1 has no OCR (docs/05 section 2). The "legacy" build is the one that runs in Node.
 */
export async function extractPdf(path: string): Promise<Extracted> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(await readFile(path));
  const task = pdfjs.getDocument({ data, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  const doc = await task.promise;
  const parts: TextPart[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = (content.items as TextItem[])
        .map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' '))
        .join('')
        .replace(/[ \t]+/g, ' ')
        .trim();
      if (text) parts.push({ location: `page ${n}`, text });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return { parts, needsOcr: doc.numPages > 0 && parts.length === 0 };
}
