import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export type PhotoFileKind = 'full' | 'thumb';

/**
 * The photo files kept on this PC: the picture as it was added and its thumbnail, named by the photo's id. A photo
 * is shown from here first, so it appears at once, works offline and survives a restart. Pictures that were added on
 * another computer are downloaded into the same folder the first time they are opened.
 */
export class PhotoStore {
  constructor(readonly dir: string) {}

  private path(id: string, kind: PhotoFileKind): string {
    // Ids are ULIDs made by this app. Anything else is refused so an id can never point outside the folder.
    if (!/^[A-Za-z0-9-]{4,64}$/.test(id)) throw new Error('Not a photo id');
    return join(this.dir, `${id}.${kind}`);
  }

  put(id: string, kind: PhotoFileKind, data: Buffer): void {
    mkdirSync(this.dir, { recursive: true });
    const target = this.path(id, kind);
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, data);
    renameSync(tmp, target);
  }

  read(id: string, kind: PhotoFileKind): Buffer | null {
    const p = this.path(id, kind);
    return existsSync(p) ? readFileSync(p) : null;
  }

  has(id: string, kind: PhotoFileKind = 'full'): boolean {
    return existsSync(this.path(id, kind));
  }

  remove(id: string): void {
    for (const kind of ['full', 'thumb'] as const) rmSync(this.path(id, kind), { force: true });
  }

  /** Every photo that has files here, with when it was last written. */
  entries(): { id: string; modifiedMs: number }[] {
    if (!existsSync(this.dir)) return [];
    const found = new Map<string, number>();
    for (const name of readdirSync(this.dir)) {
      const m = /^(.+)\.(full|thumb)$/.exec(name);
      if (!m?.[1]) continue;
      const modified = statSync(join(this.dir, name)).mtimeMs;
      found.set(m[1], Math.max(found.get(m[1]) ?? 0, modified));
    }
    return [...found].map(([id, modifiedMs]) => ({ id, modifiedMs }));
  }
}
