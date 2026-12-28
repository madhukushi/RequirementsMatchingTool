import mammoth from 'mammoth';
import type { Extracted, TextPart } from './types';

/** Paragraphs and table text, in order. Word does not store page numbers, so the place is the paragraph. */
export async function extractDocx(path: string): Promise<Extracted> {
  const { value } = await mammoth.extractRawText({ path });
  const parts: TextPart[] = [];
  let n = 0;
  for (const block of value.split(/\r?\n/)) {
    const text = block.trim();
    if (!text) continue;
    n += 1;
    parts.push({ location: `paragraph ${n}`, text });
  }
  return { parts };
}
