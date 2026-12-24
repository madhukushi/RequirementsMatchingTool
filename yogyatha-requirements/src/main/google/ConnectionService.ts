import { ulid } from 'ulid';
import { buildFormRecords, buildListRecords } from '../../shared/seedRecords';
import type { UserRecord } from '../../shared/types';
import { ServiceError } from '../services/errors';
import { GoogleAuth, NotConfiguredError, SignInCancelledError } from './GoogleAuth';
import { AuthExpiredError, GoogleApiError, GoogleHttp, type GoogleEndpoints } from './GoogleHttp';
import { GoogleSheetsAdapter } from './GoogleSheetsAdapter';
import { settingsTab, tabNames, computersTab } from './rowCodec';

/** What is remembered about the shared Sheet. Contains no secrets. */
export interface ConnectionConfig {
  spreadsheetId: string;
  folderId: string;
  email: string;
}

export interface ConfigStore {
  load(): ConnectionConfig | null;
  save(config: ConnectionConfig): void;
  clear(): void;
}

export class MemoryConfigStore implements ConfigStore {
  private config: ConnectionConfig | null = null;
  load(): ConnectionConfig | null {
    return this.config;
  }
  save(config: ConnectionConfig): void {
    this.config = config;
  }
  clear(): void {
    this.config = null;
  }
}

/**
 * demo / ready: the app can open.
 * notConfigured: this copy has no Google client id. signIn: nobody is signed in. chooseSheet: signed in, no Sheet yet.
 * noAccess: signed in, but the email is not on the Users tab. signInAgain: the saved sign-in no longer works.
 */
export type SetupStage =
  'demo' | 'ready' | 'notConfigured' | 'signIn' | 'chooseSheet' | 'noAccess' | 'signInAgain';

export interface SetupStatus {
  stage: SetupStage;
  email: string | null;
  sheetUrl: string | null;
  /** Why the stage is what it is, for noAccess and signInAgain. */
  message: string | null;
  /** A demo copy can go on with sample data. A release build cannot. */
  demoAvailable: boolean;
}

interface Deps {
  auth: GoogleAuth;
  http: GoogleHttp;
  endpoints: GoogleEndpoints;
  config: ConfigStore;
  demoAvailable: boolean;
  /** Test copies start at the sign-in screen even though demo data is allowed. */
  preferGoogle?: boolean;
  clock?: () => Date;
}

export const sheetIdFrom = (text: string): string | null => {
  const t = text.trim();
  const fromUrl = /\/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/.exec(t)?.[1];
  if (fromUrl) return fromUrl;
  return /^[A-Za-z0-9_-]{10,}$/.test(t) ? t : null;
};

const nameFromEmail = (email: string): string =>
  (email.split('@')[0] ?? 'Admin')
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(' ') || 'Admin';

/** Sign-in and choosing the shared Sheet: everything the first-run wizard does (docs/07 decision 2). */
export class ConnectionService {
  private blocked: { stage: 'noAccess' | 'signInAgain'; message: string } | null = null;

  constructor(private readonly d: Deps) {}

  status(): SetupStatus {
    const config = this.d.config.load();
    const email = this.d.auth.email();
    const base = {
      email,
      sheetUrl: config ? `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}` : null,
      message: null,
      demoAvailable: this.d.demoAvailable,
    };
    if (this.blocked) return { ...base, stage: this.blocked.stage, message: this.blocked.message };
    if (!config) {
      if (this.d.demoAvailable && !this.d.preferGoogle && !email) return { ...base, stage: 'demo' };
      if (!this.d.auth.configured) return { ...base, stage: 'notConfigured' };
      return { ...base, stage: email ? 'chooseSheet' : 'signIn' };
    }
    return { ...base, stage: email ? 'ready' : 'signInAgain' };
  }

  config(): ConnectionConfig | null {
    return this.d.config.load();
  }

  markBlocked(stage: 'noAccess' | 'signInAgain', message: string): void {
    this.blocked = { stage, message };
  }

  clearBlocked(): void {
    this.blocked = null;
  }

  async signIn(): Promise<SetupStatus> {
    try {
      await this.d.auth.signIn(
        this.blocked?.stage === 'signInAgain' ? (this.d.config.load()?.email ?? undefined) : undefined,
      );
    } catch (err) {
      throw toServiceError(err);
    }
    this.blocked = null;
    return this.status();
  }

  cancelSignIn(): void {
    this.d.auth.cancelSignIn();
  }

  /** Signs out of Google on this computer. The shared Sheet is not touched. */
  signOut(): SetupStatus {
    this.d.auth.signOut();
    this.blocked = null;
    return this.status();
  }

  /** Forgets the Sheet on this computer so another can be chosen. Records already copied here stay in the local cache of that Sheet. */
  forgetSheet(): SetupStatus {
    this.d.config.clear();
    this.blocked = null;
    return this.status();
  }

  private requireEmail(): string {
    const email = this.d.auth.email();
    if (!email) throw new ServiceError('NOT_SIGNED_IN', 'Sign in with Google first.');
    return email;
  }

  adapterFor(config: ConnectionConfig): GoogleSheetsAdapter {
    return new GoogleSheetsAdapter({
      http: this.d.http,
      endpoints: this.d.endpoints,
      spreadsheetId: config.spreadsheetId,
      folderId: config.folderId,
      ...(this.d.clock ? { clock: this.d.clock } : {}),
    });
  }

  /**
   * Makes the shared Sheet and the Drive folder, fills in the lists and forms, and makes the signed-in person the
   * first admin. Other people are added later on the Users tab.
   */
  async createSheet(title = 'Yogyatha Requirements'): Promise<SetupStatus> {
    const email = this.requireEmail();
    try {
      const made = await this.d.http.json<{ spreadsheetId: string }>('POST', this.d.endpoints.sheets, {
        properties: { title },
        sheets: [...Object.values(tabNames), computersTab, settingsTab].map((t) => ({
          properties: { title: t },
        })),
      });
      const folder = await this.d.http.json<{ id: string }>(
        'POST',
        `${this.d.endpoints.drive}/files?fields=id`,
        {
          name: 'Yogyatha',
          mimeType: 'application/vnd.google-apps.folder',
        },
      );
      const config: ConnectionConfig = { spreadsheetId: made.spreadsheetId, folderId: folder.id, email };
      const adapter = this.adapterFor(config);
      await adapter.connect();
      await this.d.http.json(
        'POST',
        `${this.d.endpoints.sheets}/${config.spreadsheetId}/values/${encodeURIComponent(`${settingsTab}!A1`)}:append?valueInputOption=RAW`,
        { values: [['folderId', folder.id]] },
      );

      const now = (this.d.clock?.() ?? new Date()).toISOString();
      const adminId = ulid();
      const stamp = { now, by: adminId };
      const admin: Omit<UserRecord, 'version'> = {
        id: adminId,
        createdAt: now,
        updatedAt: now,
        updatedBy: adminId,
        name: nameFromEmail(email),
        team: 'Management',
        role: 'admin',
        email,
        active: true,
      };
      await adapter.create('users', admin);
      const { lists, options } = buildListRecords(() => ulid(), stamp);
      await adapter.createMany('lists', lists);
      await adapter.createMany('listOptions', options);
      await adapter.createMany(
        'formConfig',
        buildFormRecords(() => ulid(), stamp),
      );

      this.d.config.save(config);
      this.blocked = null;
      return this.status();
    } catch (err) {
      throw toServiceError(err);
    }
  }

  /** Connects to a Sheet someone else made. Needs the Sheet to be shared with this Google account. */
  async connectSheet(linkOrId: string): Promise<SetupStatus> {
    const email = this.requireEmail();
    const spreadsheetId = sheetIdFrom(linkOrId);
    if (!spreadsheetId)
      throw new ServiceError('VALIDATION', 'That does not look like a link to a Google Sheet.');
    try {
      const settings = await this.d.http.json<{ values?: string[][] }>(
        'GET',
        `${this.d.endpoints.sheets}/${spreadsheetId}/values/${encodeURIComponent(`${settingsTab}!A:B`)}`,
      );
      const folderId = settings.values?.find((r) => r[0] === 'folderId')?.[1];
      if (!folderId)
        throw new ServiceError('VALIDATION', 'That Sheet was not made by Yogyatha Requirements.');
      const config: ConnectionConfig = { spreadsheetId, folderId, email };
      await this.adapterFor(config).connect();
      this.d.config.save(config);
      this.blocked = null;
      return this.status();
    } catch (err) {
      if (err instanceof GoogleApiError && (err.status === 403 || err.status === 404)) {
        throw new ServiceError(
          'FORBIDDEN',
          'This Google account cannot open that Sheet. Ask the admin to share it with you, then try again.',
        );
      }
      throw toServiceError(err);
    }
  }
}

export function toServiceError(err: unknown): Error {
  if (err instanceof ServiceError) return err;
  if (err instanceof NotConfiguredError) return new ServiceError('VALIDATION', err.message);
  if (err instanceof SignInCancelledError) return new ServiceError('VALIDATION', err.message);
  if (err instanceof AuthExpiredError) return new ServiceError('NOT_SIGNED_IN', err.message);
  if (err instanceof Error && err.name === 'OfflineError') return new ServiceError('OFFLINE', err.message);
  if (err instanceof GoogleApiError) return new ServiceError('VALIDATION', err.message);
  return err instanceof Error ? err : new Error('Something went wrong.');
}
