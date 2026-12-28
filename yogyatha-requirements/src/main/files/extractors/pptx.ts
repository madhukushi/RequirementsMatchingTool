import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import type { Extracted, TextPart } from './types';

const decode = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** The text runs (`<a:t>`) of one slide or notes page, one line per paragraph. */
function textOf(xml: string): string {
  return xml
    .split(/<\/a:p>/)
    .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => decode(m[1] ?? '')).join(''))
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

/** Text per slide, with the speaker notes of that slide after it. */
export async function extractPptx(path: string): Promise<Extracted> {
  const zip = await JSZip.loadAsync(await readFile(path));
  const number = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => number(a) - number(b));
  const parts: TextPart[] = [];
  for (const name of slides) {
    const n = number(name);
    const slide = textOf(await (zip.file(name) as JSZip.JSZipObject).async('string'));
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${n}.xml`);
    const notes = notesFile ? textOf(await notesFile.async('string')) : '';
    const text = [slide, notes && `Notes: ${notes}`].filter(Boolean).join('\n');
    if (text) parts.push({ location: `slide ${n}`, text });
  }
  return { parts };
}
