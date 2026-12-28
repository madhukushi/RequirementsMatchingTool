import { app } from 'electron';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { channels } from '../shared/channels';
import type { SyncStatus } from '../shared/types';
import type { IndexProgress } from '../shared/files';
import { createBackend, NoAccessError, type Backend } from './backend';
import { ConnectionService, type SetupStatus } from './google/ConnectionService';
import { FileConfigStore } from './google/fileStores';
import { GoogleAuth } from './google/GoogleAuth';
import { GoogleHttp } from './google/GoogleHttp';
import { googleSettings } from './google/googleSettings';
import { SafeStorageTokenStore } from './google/electronTokenStore';
import { registerHandlers } from './ipc/register';
import { electronImageTools } from './photos/electronImageTools';
import { ServiceError } from './services/errors';
import { BrowserWindow } from 'electron';

/**
 * Holds the pieces that change while the app is running: whether the shared database is connected yet, and the
 * backend that exists only once it is. The window can open before sign-in (the first-run wizard).
 */
export class Runtime {
  backend: Backend | null = null;
  readonly connection: ConnectionService;
  private handlersRegistered = false;
  private readonly dataDir = app.getPath('userData');
  /** A demo copy that chose "use Google": the next start shows the sign-in instead of the sample data. */
  private readonly googleMarker = join(this.dataDir, 'use-google');

  constructor() {
    const g = googleSettings();
    const auth: GoogleAuth = new GoogleAuth({
      clientId: g.clientId,
      clientSecret: g.clientSecret,
      endpoints: g.endpoints,
      fetch: g.fetch,
      store: new SafeStorageTokenStore(join(this.dataDir, 'google-token.bin')),
      openUrl: g.openUrl,
      onExpired: () => this.expired(),
    });
    const http = new GoogleHttp({
      fetch: g.fetch,
      getToken: (force) => auth.accessToken(force),
      onAuthExpired: () => this.expired(),
    });
    this.connection = new ConnectionService({
      auth,
      http,
      endpoints: g.endpoints,
      config: new FileConfigStore(join(this.dataDir, 'connection.json')),
      demoAvailable: __DEMO_MODE__,
      preferGoogle: g.preferGoogle || existsSync(this.googleMarker),
    });
  }

  private expired(): void {
    // Only once the app is open: before that the wizard already shows the sign-in screen.
    if (!this.backend) return;
    this.connection.markBlocked(
      'signInAgain',
      'Google needs you to sign in again. Your changes are safe on this computer.',
    );
    this.broadcastConnection();
  }

  broadcastConnection(): void {
    const status = this.connection.status();
    for (const win of BrowserWindow.getAllWindows())
      win.webContents.send(channels.connection.changed, status);
  }

  private broadcastIndex(progress: IndexProgress): void {
    for (const win of BrowserWindow.getAllWindows())
      win.webContents.send(channels.index.progressChanged, progress);
  }

  private broadcastSync(status: SyncStatus): void {
    for (const win of BrowserWindow.getAllWindows())
      win.webContents.send(channels.sync.statusChanged, status);
  }

  /** Opens the shared database if the set-up is finished. Safe to call again after the set-up changes. */
  async activate(): Promise<SetupStatus> {
    if (this.backend) return this.connection.status();
    const status = this.connection.status();
    try {
      if (status.stage === 'demo') {
        this.backend = await createBackend({
          dataDir: this.dataDir,
          onSyncStatus: (s) => this.broadcastSync(s),
          onIndexProgress: (p) => this.broadcastIndex(p),
          images: electronImageTools,
        });
      } else if (status.stage === 'ready') {
        const config = this.connection.config();
        if (config) {
          this.backend = await createBackend({
            dataDir: this.dataDir,
            onSyncStatus: (s) => this.broadcastSync(s),
            onIndexProgress: (p) => this.broadcastIndex(p),
            images: electronImageTools,
            google: {
              adapter: this.connection.adapterFor(config),
              email: config.email,
              dbName: `yogyatha-${config.spreadsheetId.slice(0, 16)}.db`,
              appVersion: app.getVersion(),
            },
          });
        }
      }
    } catch (err) {
      if (err instanceof NoAccessError) this.connection.markBlocked('noAccess', err.message);
      else throw err;
    }
    if (this.backend && !this.handlersRegistered) {
      registerHandlers(this.backend);
      this.handlersRegistered = true;
    }
    return this.connection.status();
  }

  rememberGoogleChoice(): void {
    writeFileSync(this.googleMarker, '1');
  }

  /** Admins only once the app is open. Before that nobody has a role yet. */
  requireAdminIfOpen(): void {
    if (!this.backend) return;
    if (!this.backend.session.isRole('admin'))
      throw new ServiceError('FORBIDDEN', 'Only an admin can do this.');
  }

  async close(): Promise<void> {
    await this.backend?.close();
  }
}
