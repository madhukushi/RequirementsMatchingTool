import { app, BrowserWindow, safeStorage, shell } from 'electron';
import { createHash } from 'node:crypto';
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
import { GoogleDriveAdapter } from './google/GoogleDriveAdapter';
import { OneDriveAuth } from './oneDrive/OneDriveAuth';
import { SafeStorageOneDriveTokenStore } from './oneDrive/OneDriveAuth';
import { FileOneDriveTokenPersistence } from './oneDrive/fileStores';
import { OneDriveApiError, OneDriveHttp } from './oneDrive/OneDriveHttp';
import { OneDriveAdapter } from './oneDrive/OneDriveWorkbookAdapter';
import { oneDriveShareIdFrom, oneDriveWorkbookUrl } from './oneDrive/OneDriveLinks';
import { registerHandlers } from './ipc/register';
import { electronImageTools } from './photos/electronImageTools';
import { ServiceError } from './services/errors';
import { initializeSharedStore } from './services/initializeSharedStore';
import { ActiveStorageStore, type ActiveStorage } from './storage/ActiveStorageStore';

/**
 * Holds the pieces that change while the app is running: whether the shared database is connected yet, and the
 * backend that exists only once it is. The window can open before sign-in (the first-run wizard).
 */
export class Runtime {
  backend: Backend | null = null;
  readonly connection: ConnectionService;
  readonly activeStorage: ActiveStorageStore;
  private readonly googleAuth: GoogleAuth;
  private readonly googleHttp: GoogleHttp;
  private readonly oneDriveAuth: OneDriveAuth;
  private readonly oneDriveHttp: OneDriveHttp;
  private oneDriveExpired = false;
  private oneDriveNoAccess: string | null = null;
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
    this.googleAuth = auth;
    const http = new GoogleHttp({
      fetch: g.fetch,
      getToken: (force) => auth.accessToken(force),
      onAuthExpired: () => this.expired(),
    });
    this.googleHttp = http;
    const tenant = __MICROSOFT_TENANT__ || 'common';
    const oneDriveAuth = new OneDriveAuth({
      clientId: __MICROSOFT_CLIENT_ID__ || undefined,
      tenant,
      fetch,
      store: new SafeStorageOneDriveTokenStore(
        safeStorage,
        new FileOneDriveTokenPersistence(join(this.dataDir, 'oneDrive-token.bin')),
      ),
      openUrl: async (url) => {
        if (new URL(url).origin !== 'https://login.microsoftonline.com')
          throw new Error('Microsoft sign-in used an unexpected host.');
        await shell.openExternal(url);
      },
      onExpired: () => {
        this.oneDriveExpired = true;
        this.broadcastConnection();
      },
    });
    this.oneDriveAuth = oneDriveAuth;
    this.oneDriveHttp = new OneDriveHttp({
      fetch,
      getToken: (force) => oneDriveAuth.accessToken(force),
      onUnauthorized: () => oneDriveAuth.handleUnauthorized(),
    });
    this.activeStorage = new ActiveStorageStore(join(this.dataDir, 'storage.json'));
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
    this.connection.markBlocked(
      'signInAgain',
      'Google needs you to sign in again. Your changes are safe on this computer.',
    );
    this.broadcastConnection();
  }

  status(): SetupStatus {
    const active = this.activeStorage.loadActive();
    if (active?.kind === 'googleDrive') {
      const googleStatus = this.connection.status();
      if (googleStatus.stage === 'signInAgain')
        return { ...googleStatus, provider: 'googleDrive', email: active.email, sheetUrl: null };
      const signedIn = this.googleAuth.email() === active.email;
      return {
        stage: signedIn ? 'ready' : 'signInAgain',
        provider: 'googleDrive',
        email: active.email,
        sheetUrl: null,
        message: signedIn ? null : 'Google needs you to sign in again. Your changes are safe on this computer.',
        demoAvailable: __DEMO_MODE__,
      };
    }
    if (active?.kind === 'oneDrive') {
      const signedIn = this.oneDriveAuth.email() === active.email && !this.oneDriveExpired;
      const stage = !this.oneDriveAuth.configured
        ? 'notConfigured'
        : this.oneDriveExpired || !signedIn
          ? 'signInAgain'
          : this.oneDriveNoAccess
            ? 'noAccess'
            : 'ready';
      return {
        stage,
        provider: 'oneDrive',
        email: active.email,
        sheetUrl: null,
        message: !this.oneDriveAuth.configured
          ? 'Microsoft sign-in is not set up in this copy of the app.'
          : this.oneDriveExpired || !signedIn
            ? 'Microsoft needs you to sign in again. Your changes are safe on this computer.'
            : this.oneDriveNoAccess,
        demoAvailable: __DEMO_MODE__,
      };
    }
    const status = this.connection.status();
    return active?.kind === 'googleSheet' ? { ...status, provider: 'googleSheet' } : status;
  }

  broadcastConnection(): void {
    const status = this.status();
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
    if (this.backend) return this.status();
    let active = this.activeStorage.loadActive();
    const connection = this.connection.config();
    if (!active && connection) {
      active = {
        kind: 'googleSheet',
        targetId: connection.spreadsheetId,
        email: connection.email,
      };
      this.activeStorage.activate(active);
    }
    if (active?.kind === 'oneDrive') this.oneDriveNoAccess = null;
    const status = this.status();
    try {
      if (active?.kind === 'googleDrive' && status.stage === 'ready') {
        this.backend = await createBackend({
          dataDir: this.dataDir,
          onSyncStatus: (s) => this.broadcastSync(s),
          onIndexProgress: (p) => this.broadcastIndex(p),
          images: electronImageTools,
          shared: {
            adapter: this.googleDriveAdapter(active.targetId),
            email: active.email,
            dbName: this.sharedDbName('google-drive', active.targetId),
            appVersion: app.getVersion(),
          },
        });
      } else if (active?.kind === 'oneDrive' && status.stage === 'ready') {
        this.backend = await createBackend({
          dataDir: this.dataDir,
          onSyncStatus: (s) => this.broadcastSync(s),
          onIndexProgress: (p) => this.broadcastIndex(p),
          images: electronImageTools,
          shared: {
            adapter: this.oneDriveAdapter(active),
            email: active.email,
            dbName: this.sharedDbName('one-drive', active.targetId),
            appVersion: app.getVersion(),
          },
        });
      } else if (active?.kind === 'googleSheet' && status.stage === 'ready' && connection) {
        this.backend = await createBackend({
          dataDir: this.dataDir,
          onSyncStatus: (s) => this.broadcastSync(s),
          onIndexProgress: (p) => this.broadcastIndex(p),
          images: electronImageTools,
          shared: {
            adapter: this.connection.adapterFor(connection),
            email: connection.email,
            dbName: `yogyatha-${connection.spreadsheetId.slice(0, 16)}.db`,
            appVersion: app.getVersion(),
          },
        });
      } else if (status.stage === 'demo') {
        this.backend = await createBackend({
          dataDir: this.dataDir,
          onSyncStatus: (s) => this.broadcastSync(s),
          onIndexProgress: (p) => this.broadcastIndex(p),
          images: electronImageTools,
        });
      }
    } catch (err) {
      if (err instanceof NoAccessError) {
        if (active?.kind === 'oneDrive') {
          if (!this.oneDriveExpired) this.oneDriveNoAccess = err.message;
        } else if (this.connection.status().stage !== 'signInAgain') {
          this.connection.markBlocked('noAccess', err.message);
        }
      } else throw err;
    }
    if (this.backend && !this.handlersRegistered) {
      registerHandlers(this.backend);
      this.handlersRegistered = true;
    }
    return this.status();
  }

  async useGoogleDrive(folderLink?: string): Promise<SetupStatus> {
    this.requireAdminIfOpen();
    if (!this.googleAuth.email()) await this.connection.signIn();
    const email = this.googleAuth.email();
    if (!email) throw new ServiceError('NOT_SIGNED_IN', 'Sign in with Google first.');

    let folderId = folderLink
      ? googleDriveFolderIdFrom(folderLink)
      : this.activeStorage.get('googleDrive')?.targetId;
    if (folderLink && !folderId)
      throw new ServiceError('VALIDATION', 'That does not look like a Google Drive folder link.');
    if (!folderId && !folderLink) folderId = this.connection.config()?.folderId;
    if (!folderId) {
      const g = googleSettings();
      const folder = await this.googleHttp.json<{ id: string }>(
        'POST',
        `${g.endpoints.drive}/files?fields=id`,
        { name: 'Yogyatha Requirements', mimeType: 'application/vnd.google-apps.folder' },
      );
      folderId = folder.id;
    }
    const adapter = this.googleDriveAdapter(folderId);
    await adapter.connect();
    const health = await adapter.health();
    if (!health.ok) throw new Error(health.message || 'The Google Drive folder could not be opened.');
    const users = await adapter.list('users');
    if (users.length === 0) {
      if (!(await adapter.isEmpty()))
        throw new ServiceError(
          'VALIDATION',
          'This Drive folder already contains data but has no Yogyatha users list. Ask an admin to check the folder.',
        );
      await initializeSharedStore(adapter, email);
    } else if (!users.some((user) => user.active && !user.deletedAt && user.email.toLowerCase() === email)) {
      throw new ServiceError(
        'FORBIDDEN',
        `${email} is not on the Users list. Ask an admin to add you, then try again.`,
      );
    }
    this.activeStorage.activate({
      kind: 'googleDrive',
      targetId: folderId,
      email,
      ...(adapter.sharedUrl ? { sharedUrl: adapter.sharedUrl } : {}),
    });
    this.restart();
    return this.status();
  }

  async useOneDrive(workbookLink?: string): Promise<SetupStatus> {
    this.requireAdminIfOpen();
    const saved = this.activeStorage.get('oneDrive');
    let email = this.oneDriveAuth.email();
    if (!email) {
      await this.oneDriveAuth.signIn(saved && !workbookLink ? saved.email : undefined);
      email = this.oneDriveAuth.email();
    }
    if (!workbookLink && saved && saved.email !== email) {
      this.oneDriveAuth.signOut();
      await this.oneDriveAuth.signIn(saved.email);
      email = this.oneDriveAuth.email();
    }
    if (!email) throw new ServiceError('NOT_SIGNED_IN', 'Sign in with Microsoft first.');
    if (!workbookLink && saved && saved.email !== email)
      throw new ServiceError('FORBIDDEN', 'Sign in with the Microsoft account saved for this workbook.');

    let itemId: string | undefined;
    let driveId: string | undefined;
    let adapter: OneDriveAdapter;
    if (workbookLink) {
      const shareUrl = oneDriveWorkbookUrl(workbookLink);
      if (!shareUrl) throw new ServiceError('VALIDATION', 'That does not look like a OneDrive workbook link.');
      const shareId = oneDriveShareIdFrom(shareUrl);
      if (!shareId) throw new ServiceError('VALIDATION', 'That does not look like a OneDrive workbook link.');
      let item: {
        id: string;
        name?: string;
        file?: object;
        parentReference?: { driveId?: string };
      };
      try {
        item = await this.oneDriveHttp.json(
          'GET',
          `${this.oneDriveHttp.graphBase}/shares/${encodeURIComponent(shareId)}/driveItem?$select=id,name,parentReference,file`,
        );
      } catch (err) {
        if (err instanceof OneDriveApiError && (err.status === 403 || err.status === 404))
          throw new ServiceError('FORBIDDEN', 'This Microsoft account cannot open that workbook link.');
        throw err;
      }
      if (!item.id || !item.file || !item.name?.toLowerCase().endsWith('.xlsx'))
        throw new ServiceError('VALIDATION', 'Choose a shared Excel workbook (.xlsx) for Yogyatha Requirements.');
      itemId = item.id;
      driveId = item.parentReference?.driveId;
      adapter = new OneDriveAdapter({
        http: this.oneDriveHttp,
        workbookItemId: itemId,
        ...(driveId ? { driveId } : {}),
      });
    } else if (saved) {
      driveId = saved.driveId;
      adapter = this.oneDriveAdapter(saved);
    } else {
      adapter = new OneDriveAdapter({
        http: this.oneDriveHttp,
        workbookPath: 'Yogyatha Requirements.xlsx',
      });
    }

    await adapter.connect();
    const health = await adapter.health();
    if (!health.ok) throw new Error(health.message || 'The OneDrive workbook could not be opened.');
    const users = await adapter.list('users');
    if (users.length === 0) {
      if (!(await adapter.isEmpty()))
        throw new ServiceError(
          'VALIDATION',
          'This workbook already contains data but has no Yogyatha users list. Ask an admin to check the workbook.',
        );
      await initializeSharedStore(adapter, email);
    }
    else if (!users.some((user) => user.active && !user.deletedAt && user.email.toLowerCase() === email)) {
      throw new ServiceError(
        'FORBIDDEN',
        `${email} is not on the Users list. Ask an admin to add you, then try again.`,
      );
    }
    itemId = adapter.workbookItemId;
    if (!itemId) throw new Error('Microsoft Graph did not identify the OneDrive workbook.');
    this.oneDriveExpired = false;
    this.activeStorage.activate({
      kind: 'oneDrive',
      targetId: itemId,
      email,
      ...(driveId ? { driveId } : {}),
    });
    this.restart();
    return this.status();
  }

  useGoogleSheet(): SetupStatus {
    this.requireAdminIfOpen();
    const config = this.connection.config();
    if (config && this.googleAuth.email() === config.email) {
      this.activeStorage.activate({
        kind: 'googleSheet',
        targetId: config.spreadsheetId,
        email: config.email,
      });
    } else {
      this.activeStorage.clearActive();
      this.rememberGoogleChoice();
    }
    this.restart();
    return this.status();
  }

  async signInOneDrive(): Promise<SetupStatus> {
    const active = this.activeStorage.get('oneDrive');
    const signedIn = await this.oneDriveAuth.signIn(active?.email);
    if (active && signedIn.email !== active.email)
      this.activeStorage.activate({ ...active, email: signedIn.email });
    this.oneDriveExpired = false;
    this.oneDriveNoAccess = null;
    if (this.backend) await this.backend.engine.syncNow();
    else await this.activate();
    this.broadcastConnection();
    return this.status();
  }

  cancelOneDriveSignIn(): void {
    this.oneDriveAuth.cancelSignIn();
  }

  signOutOneDrive(): SetupStatus {
    this.oneDriveAuth.signOut();
    this.oneDriveExpired = false;
    this.broadcastConnection();
    return this.status();
  }

  private googleDriveAdapter(folderId: string): GoogleDriveAdapter {
    const g = googleSettings();
    return new GoogleDriveAdapter({ http: this.googleHttp, endpoints: g.endpoints, folderId });
  }

  private oneDriveAdapter(storage: Pick<ActiveStorage, 'targetId' | 'driveId'>): OneDriveAdapter {
    return new OneDriveAdapter({
      http: this.oneDriveHttp,
      workbookItemId: storage.targetId,
      ...(storage.driveId ? { driveId: storage.driveId } : {}),
    });
  }

  private sharedDbName(provider: string, targetId: string): string {
    const suffix = createHash('sha256').update(targetId).digest('hex').slice(0, 16);
    return `yogyatha-${provider}-${suffix}.db`;
  }

  private restart(): void {
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 200);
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

export function googleDriveFolderIdFrom(text: string): string | null {
  const value = text.trim();
  if (/^[A-Za-z0-9_-]{10,}$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['drive.google.com', 'docs.google.com'].includes(url.hostname)) return null;
    const id = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(url.pathname)?.[1] ?? url.searchParams.get('id');
    return id && /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : null;
  } catch {
    return null;
  }

}
