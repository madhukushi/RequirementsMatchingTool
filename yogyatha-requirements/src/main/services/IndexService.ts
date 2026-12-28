import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { IndexOverview, SearchHit } from '../../shared/files';
import { isInside } from '../files/Indexer';
import type { ServiceContext } from './context';
import { ServiceError } from './errors';

export const searchSchema = z.object({
  query: z.string().max(500),
  limit: z.number().int().min(1).max(50).optional(),
});
export const folderIdSchema = z.string().min(1);

const folderId = (path: string): string => createHash('sha1').update(path).digest('hex').slice(0, 12);

/**
 * Which folders this computer reads for AI, and the keyword search over what was read (docs/05 sections 2 and 6).
 * Only an admin chooses folders. Paths come from the system folder picker in the main process, never from the window.
 */
export class IndexService {
  constructor(private readonly ctx: ServiceContext) {}

  private get indexer() {
    if (!this.ctx.indexer) throw new ServiceError('VALIDATION', 'File search is not available.');
    return this.ctx.indexer;
  }

  overview(): IndexOverview {
    this.ctx.session.requireUser();
    const indexer = this.indexer;
    const store = this.ctx.indexStore;
    const folders = indexer.folders().map((path) => ({
      id: folderId(path),
      path,
      fileCount: store?.countUnder(path) ?? 0,
    }));
    const progress = indexer.progress();
    return {
      consented: this.ctx.indexStore?.getMeta('consented') === '1',
      folders,
      fileTypes: indexer.fileTypes(),
      fileCount: progress.indexed,
      progress,
    };
  }

  /** The admin has read "AI will read the files in these folders" (docs/05 section 6). It is asked once per computer. */
  acceptConsent(): IndexOverview {
    this.ctx.session.requireAdmin();
    this.ctx.indexStore?.setMeta('consented', '1');
    return this.overview();
  }

  /** Adds a folder the system picker returned. A folder inside one already chosen is not added twice. */
  async addFolder(path: string): Promise<IndexOverview> {
    this.ctx.session.requireAdmin();
    if (this.ctx.indexStore?.getMeta('consented') !== '1') {
      throw new ServiceError('VALIDATION', 'Read and accept the message about what AI reads first.');
    }
    const full = resolve(path);
    let isFolder = false;
    try {
      isFolder = statSync(full).isDirectory();
    } catch {
      // handled below
    }
    if (!isFolder) throw new ServiceError('VALIDATION', 'That folder could not be opened.');
    const current = this.indexer.folders();
    if (current.some((f) => isInside(full, f))) {
      throw new ServiceError('VALIDATION', 'That folder is already included.');
    }
    // A folder that holds folders chosen earlier replaces them.
    const kept = current.filter((f) => !isInside(f, full));
    this.indexer.setFolders([...kept, full]);
    return this.overview();
  }

  async removeFolder(id: string): Promise<IndexOverview> {
    this.ctx.session.requireAdmin();
    const current = this.indexer.folders();
    if (!current.some((f) => folderId(f) === id))
      throw new ServiceError('NOT_FOUND', 'That folder is not in the list.');
    this.indexer.setFolders(current.filter((f) => folderId(f) !== id));
    return this.overview();
  }

  setPaused(paused: boolean): IndexOverview {
    this.ctx.session.requireAdmin();
    if (paused) this.indexer.pause();
    else this.indexer.resume();
    return this.overview();
  }

  /** Looks at every file again, including the ones that could not be read last time. */
  readAgain(): IndexOverview {
    this.ctx.session.requireAdmin();
    void this.indexer.rescan(true);
    return this.overview();
  }

  /** Keyword search over the files read on this computer. */
  search(input: unknown): SearchHit[] {
    this.ctx.session.requireUser();
    const parsed = searchSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('VALIDATION', 'Type a question or a few words to look for.');
    if (!this.ctx.indexStore) return [];
    return this.ctx.indexStore.search(parsed.data.query, parsed.data.limit ?? 20, this.ctx.computerId);
  }
}
