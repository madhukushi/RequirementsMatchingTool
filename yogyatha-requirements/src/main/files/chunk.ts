import type { TextPart } from './extractors/types';

export interface Chunk {
  location: string;
  text: string;
}

const small = 500;
const large = 800;

/** Cuts a long text at a sentence or word boundary, in pieces of at most `large` characters. */
function split(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > large) {
    let cut = rest.lastIndexOf('. ', large);
    if (cut < small) cut = rest.lastIndexOf(' ', large);
    if (cut < small) cut = large;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Spreadsheet rows and paragraphs are short and can share a chunk. A page, slide or heading keeps its own, so a source stays exact. */
const joinable = (location: string): boolean => /row \d+$|^paragraph \d+$/.test(location);

/**
 * Chunks of about 500 to 800 characters (docs/05 section 2). Short parts, such as spreadsheet rows, are joined until a
 * chunk is big enough, and the chunk keeps the place of its first part. Other parts are never joined.
 */
export function chunkParts(parts: readonly TextPart[]): Chunk[] {
  const chunks: Chunk[] = [];
  let current: Chunk | null = null;
  const flush = () => {
    if (current?.text) chunks.push(current);
    current = null;
  };
  for (const part of parts) {
    if (current && !(joinable(current.location) && joinable(part.location))) flush();
    for (const piece of split(part.text)) {
      if (current && current.text.length + piece.length + 1 > large) flush();
      if (current) current.text += `\n${piece}`;
      else current = { location: part.location, text: piece };
      if (current.text.length >= small) flush();
    }
  }
  flush();
  return chunks;
}
