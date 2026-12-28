import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { attachmentTypes } from '../../shared/attachments';

/** A name Windows accepts, ending in the extension of its type, so it opens in the right program and no other. */
export function safeFileName(name: string, type: string): string {
  const known = attachmentTypes.find((t) => t === type);
  if (!known) throw new Error('Not a file type this app keeps');
  const base = name
    .replace(/\.[^.]*$/, '')
    // eslint-disable-next-line no-control-regex -- Windows refuses control characters in a file name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80)
    .trim();
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base);
  return `${!base || reserved ? `File ${base}`.trim() : base}.${known.toLowerCase()}`;
}

/**
 * The files of File fields kept on this PC, one folder for each file, named by its id. They are read-only, because an
 * edit made here would not reach the shared folder. A file added on another computer is downloaded the first time it
 * is opened.
 */
export class AttachmentStore {
  constructor(readonly dir: string) {}

  private folder(id: string): string {
    // Ids are ULIDs made by this app. Anything else is refused so an id can never point outside the folder.
    if (!/^[A-Za-z0-9-]{4,64}$/.test(id)) throw new Error('Not a file id');
    return join(this.dir, id);
  }

  put(id: string, name: string, type: string, data: Buffer): string {
    const folder = this.folder(id);
    const target = join(folder, safeFileName(name, type));
    this.remove(id);
    mkdirSync(folder, { recursive: true });
    const tmp = join(folder, 'part.tmp');
    writeFileSync(tmp, data);
    renameSync(tmp, target);
    chmodSync(target, 0o444);
    return target;
  }

  /** The file on this PC, or null when it is not here. A write that was cut short does not count. */
  path(id: string): string | null {
    const folder = this.folder(id);
    if (!existsSync(folder)) return null;
    const name = readdirSync(folder).find((n) => /\.(pdf|docx|xlsx|pptx)$/i.test(n) && !n.startsWith('~$'));
    return name ? join(folder, name) : null;
  }

  remove(id: string): void {
    const folder = this.folder(id);
    if (!existsSync(folder)) return;
    // Windows does not delete a read-only file.
    for (const name of readdirSync(folder)) chmodSync(join(folder, name), 0o666);
    rmSync(folder, { recursive: true, force: true });
  }

  entries(): { id: string; modifiedMs: number }[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^[A-Za-z0-9-]{4,64}$/.test(e.name))
      .map((e) => ({ id: e.name, modifiedMs: statSync(join(this.dir, e.name)).mtimeMs }));
  }
}
