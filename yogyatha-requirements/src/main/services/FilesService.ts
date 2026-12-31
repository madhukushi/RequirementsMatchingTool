import type { ComputerInfo } from '../../shared/types';
import type { ServiceContext } from './context';
import { GoogleSheetsAdapter } from '../google/GoogleSheetsAdapter';

export interface FilesOverview {
  kind: 'memory' | 'googleSheet' | 'googleDrive' | 'oneDrive';
  /** Sample data that is not shared. */
  demo: boolean;
  sheetUrl: string | null;
  sharedUrl: string | null;
  email: string | null;
  /** The name this computer goes by in the list below. */
  thisComputer: string;
  computers: ComputerInfo[];
  /** The list could not be read because the shared database cannot be reached. */
  offline: boolean;
}

/** The Files and sync screen (screen 6): where records are saved and which computers use them. */
export class FilesService {
  constructor(private readonly ctx: ServiceContext) {}

  async overview(): Promise<FilesOverview> {
    const user = this.ctx.session.requireUser();
    let computers: ComputerInfo[] = [];
    let offline = false;
    try {
      computers = await this.ctx.adapter.computers();
    } catch {
      offline = true;
    }
    // This computer's own folders and counts are read from the index, so they are never a heartbeat behind.
    const indexer = this.ctx.indexer;
    if (indexer) {
      const mine = indexer.summary();
      const at = computers.findIndex((c) => c.id === this.ctx.computerId);
      const current = computers[at];
      if (current) computers[at] = { ...current, ...mine };
      else
        computers.push({
          id: this.ctx.computerId,
          name: this.ctx.computerId,
          userEmail: user.email,
          lastSeen: this.ctx.clock().toISOString(),
          appVersion: '',
          ...mine,
        });
    }
    computers.sort((a, b) => a.name.localeCompare(b.name));
    return {
      kind: this.ctx.adapter.kind,
      demo: this.ctx.session.current()?.demo ?? false,
      sheetUrl: this.ctx.adapter instanceof GoogleSheetsAdapter ? this.ctx.adapter.spreadsheetUrl : null,
      sharedUrl: this.ctx.adapter.sharedUrl ?? null,
      email: user.email,
      thisComputer: this.ctx.computerId,
      computers,
      offline,
    };
  }

  /** "Is the shared database reachable right now?" for the connection test. */
  async test(): Promise<{ ok: boolean; message?: string }> {
    this.ctx.session.requireUser();
    return this.ctx.adapter.health();
  }
}
