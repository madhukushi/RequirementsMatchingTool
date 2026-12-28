import { readFile } from 'node:fs/promises';
import type { Extracted, TextPart } from './types';

/** Markdown is split by heading, plain text by blank lines. */
export async function extractText(path: string, markdown: boolean): Promise<Extracted> {
  const raw = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
  const parts: TextPart[] = [];
  if (markdown) {
    let heading = 'start';
    let lines: string[] = [];
    const flush = () => {
      const text = lines.join('\n').trim();
      if (text) parts.push({ location: heading, text });
      lines = [];
    };
    for (const line of raw.split(/\r?\n/)) {
      const h = /^#{1,6}\s+(.*)$/.exec(line);
      if (h) {
        flush();
        heading = h[1]?.trim() || heading;
      } else lines.push(line);
    }
    flush();
  } else {
    let n = 0;
    for (const block of raw.split(/\r?\n\s*\r?\n/)) {
      n += 1;
      const text = block.trim();
      if (text) parts.push({ location: `paragraph ${n}`, text });
    }
  }
  return { parts };
}
