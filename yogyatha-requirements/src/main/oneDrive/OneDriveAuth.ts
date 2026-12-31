import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OfflineError } from '../storage/StorageAdapter';

export interface OneDriveTokenSet {
  refreshToken: string;
  email: string;
}

export interface OneDriveTokenStore {
  load(): OneDriveTokenSet | null;
  save(tokens: OneDriveTokenSet): void;
  clear(): void;
}

/** Persistence is deliberately separate from encryption so the host can use its own user-data location. */
export interface SecretPersistence {
  read(): string | null;
  write(value: string): void;
  clear(): void;
}

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

/** Stores only encrypted refresh credentials; access tokens remain in memory. */
export class SafeStorageOneDriveTokenStore implements OneDriveTokenStore {
  constructor(
    private readonly safeStorage: SafeStorageLike,
    private readonly persistence: SecretPersistence,
  ) {}

  load(): OneDriveTokenSet | null {
    const encrypted = this.persistence.read();
    if (encrypted === null) return null;
    this.assertEncryptionAvailable();
    try {
      const parsed = JSON.parse(
        this.safeStorage.decryptString(Buffer.from(encrypted, 'base64')),
      ) as Partial<OneDriveTokenSet>;
      if (typeof parsed.refreshToken !== 'string' || typeof parsed.email !== 'string') {
        this.persistence.clear();
        return null;
      }
      return { refreshToken: parsed.refreshToken, email: parsed.email };
    } catch {
      this.persistence.clear();
      return null;
    }
  }

  save(tokens: OneDriveTokenSet): void {
    this.assertEncryptionAvailable();
    const encrypted = this.safeStorage.encryptString(JSON.stringify(tokens)).toString('base64');
    this.persistence.write(encrypted);
  }

  clear(): void {
    this.persistence.clear();
  }

  private assertEncryptionAvailable(): void {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure sign-in storage is unavailable on this computer.');
    }
  }
}

export class MemoryOneDriveTokenStore implements OneDriveTokenStore {
  private tokens: OneDriveTokenSet | null = null;
  load(): OneDriveTokenSet | null {
    return this.tokens ? { ...this.tokens } : null;
  }
  save(tokens: OneDriveTokenSet): void {
    this.tokens = { ...tokens };
  }
  clear(): void {
    this.tokens = null;
  }
}

export class OneDriveNotConfiguredError extends Error {
  readonly code = 'NOT_CONFIGURED';
  constructor() {
    super('Microsoft sign-in is not set up in this copy of the app.');
    this.name = 'OneDriveNotConfiguredError';
  }
}

export class OneDriveSignInCancelledError extends Error {
  readonly code = 'CANCELLED';
  constructor(message = 'Sign-in was not finished.') {
    super(message);
    this.name = 'OneDriveSignInCancelledError';
  }
}

export class OneDriveAuthExpiredError extends Error {
  readonly code = 'AUTH_EXPIRED';
  constructor() {
    super('Sign in with Microsoft again to continue.');
    this.name = 'OneDriveAuthExpiredError';
  }
}

export interface OneDriveAuthEndpoints {
  authorize: string;
  token: string;
  me: string;
}

export const oneDriveAuthEndpoints: OneDriveAuthEndpoints = {
  authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  me: 'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',
};

function endpointsForTenant(tenant: string): OneDriveAuthEndpoints {
  const authority = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;
  return { ...oneDriveAuthEndpoints, authorize: `${authority}/authorize`, token: `${authority}/token` };
}

export type OneDriveFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface OneDriveAuthOptions {
  clientId: string | undefined;
  tenant?: string;
  endpoints?: OneDriveAuthEndpoints;
  scopes?: readonly string[];
  fetch: OneDriveFetch;
  store: OneDriveTokenStore;
  openUrl: (url: string) => Promise<void>;
  now?: () => number;
  signInTimeoutMs?: number;
  onExpired?: () => void;
}

export const oneDriveScopes = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'User.Read',
  'Files.ReadWrite',
];

const base64Url = (bytes: Buffer): string => bytes.toString('base64url');
const callbackPage = (ok: boolean): string =>
  `<!doctype html><meta charset="utf-8"><title>Yogyatha Requirements</title><body style="font-family:Segoe UI,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1 style="font-size:1.25rem">${
    ok ? 'You are signed in' : 'Sign-in did not finish'
  }</h1><p>${ok ? 'You can close this tab and return to Yogyatha Requirements.' : 'Return to Yogyatha Requirements and try again.'}</p>`;

interface PendingSignIn {
  server: Server;
  cancel: () => void;
}

/** Microsoft OAuth authorization-code flow using PKCE and a short-lived loopback callback. */
export class OneDriveAuth {
  private access: { token: string; expiresAt: number } | null = null;
  private pending: PendingSignIn | null = null;
  private refreshFlight: Promise<string> | null = null;
  private signInGeneration = 0;
  private readonly now: () => number;
  private readonly endpoints: OneDriveAuthEndpoints;

  constructor(private readonly o: OneDriveAuthOptions) {
    this.now = o.now ?? Date.now;
    this.endpoints = o.endpoints ?? endpointsForTenant(o.tenant?.trim() || 'common');
  }

  get configured(): boolean {
    return !!this.o.clientId;
  }

  email(): string | null {
    return this.o.store.load()?.email ?? null;
  }

  isSignedIn(): boolean {
    return this.o.store.load() !== null;
  }

  signOut(): void {
    this.cancelSignIn();
    this.access = null;
    this.o.store.clear();
  }

  cancelSignIn(): void {
    this.signInGeneration += 1;
    this.pending?.cancel();
  }

  async signIn(loginHint?: string): Promise<{ email: string }> {
    const clientId = this.o.clientId;
    if (!clientId) throw new OneDriveNotConfiguredError();
    this.cancelSignIn();
    const generation = this.signInGeneration;
    this.access = null;

    const verifier = base64Url(randomBytes(32));
    const challenge = base64Url(createHash('sha256').update(verifier).digest());
    const state = base64Url(randomBytes(16));
    const { code, redirectUri } = await this.waitForCallback(clientId, challenge, state, loginHint);
    this.assertCurrentSignIn(generation);
    const tokens = await this.tokenCall({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
    this.assertCurrentSignIn(generation);
    if (!tokens.refresh_token) {
      throw new OneDriveSignInCancelledError('Microsoft did not allow the app to stay signed in. Try again.');
    }

    const email = await this.getEmail(tokens.access_token);
    this.assertCurrentSignIn(generation);
    this.o.store.save({ refreshToken: tokens.refresh_token, email });
    this.access = { token: tokens.access_token, expiresAt: this.now() + tokens.expires_in * 1000 };
    return { email };
  }

  async accessToken(force = false): Promise<string> {
    if (!force && this.access && this.access.expiresAt - this.now() > 60_000) return this.access.token;
    if (this.refreshFlight) return this.refreshFlight;
    const saved = this.o.store.load();
    if (!saved) throw this.expired();
    this.refreshFlight = this.refresh(saved);
    try {
      return await this.refreshFlight;
    } finally {
      this.refreshFlight = null;
    }
  }

  /** Called after Graph rejects a refreshed access token. */
  handleUnauthorized(): OneDriveAuthExpiredError {
    this.access = null;
    this.o.store.clear();
    return this.expired();
  }

  private async refresh(saved: OneDriveTokenSet): Promise<string> {
    const generation = this.signInGeneration;
    let tokens: TokenResponse;
    try {
      tokens = await this.tokenCall({ grant_type: 'refresh_token', refresh_token: saved.refreshToken });
    } catch (err) {
      if (err instanceof OneDriveAuthExpiredError) {
        this.o.store.clear();
        this.access = null;
      }
      throw err;
    }
    if (generation !== this.signInGeneration) throw new OneDriveAuthExpiredError();
    if (tokens.refresh_token) this.o.store.save({ ...saved, refreshToken: tokens.refresh_token });
    this.access = { token: tokens.access_token, expiresAt: this.now() + tokens.expires_in * 1000 };
    return tokens.access_token;
  }

  private expired(): OneDriveAuthExpiredError {
    this.o.onExpired?.();
    return new OneDriveAuthExpiredError();
  }

  private assertCurrentSignIn(generation: number): void {
    if (generation !== this.signInGeneration) throw new OneDriveSignInCancelledError();
  }

  private async waitForCallback(
    clientId: string,
    challenge: string,
    state: string,
    loginHint?: string,
  ): Promise<{ code: string; redirectUri: string }> {
    return new Promise((resolve, reject) => {
      let redirectUri = '';
      let settled = false;
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname !== '/callback') {
          res.writeHead(404).end();
          return;
        }
        if (url.searchParams.get('state') !== state) {
          res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }).end(callbackPage(false));
          return;
        }
        const code = url.searchParams.get('code');
        const valid = !!code && !url.searchParams.has('error');
        res
          .writeHead(valid ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' })
          .end(callbackPage(valid));
        finish(valid && code ? { code, redirectUri } : new OneDriveSignInCancelledError());
      });
      const finish = (result: { code: string; redirectUri: string } | Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.pending?.server === server) this.pending = null;
        server.close();
        if (result instanceof Error) reject(result);
        else resolve(result);
      };
      const timer = setTimeout(
        () => finish(new OneDriveSignInCancelledError('Sign-in took too long. Try again.')),
        this.o.signInTimeoutMs ?? 5 * 60_000,
      );
      timer.unref?.();
      server.on('error', () =>
        finish(new OneDriveSignInCancelledError('The sign-in callback could not be opened.')),
      );
      this.pending = { server, cancel: () => finish(new OneDriveSignInCancelledError()) };
      server.listen(0, '127.0.0.1', () => {
        // Microsoft ignores the port only for "localhost", and the port here is different each time. The app is
        // registered with http://localhost/callback. The server itself still listens on this computer only.
        redirectUri = `http://localhost:${(server.address() as AddressInfo).port}/callback`;
        const params = new URLSearchParams({
          client_id: clientId,
          response_type: 'code',
          redirect_uri: redirectUri,
          response_mode: 'query',
          scope: (this.o.scopes ?? oneDriveScopes).join(' '),
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state,
        });
        if (loginHint) params.set('login_hint', loginHint);
        this.o
          .openUrl(`${this.endpoints.authorize}?${params}`)
          .catch(() => finish(new OneDriveSignInCancelledError('The system browser could not be opened.')));
      });
    });
  }

  private async getEmail(accessToken: string): Promise<string> {
    let response: Response;
    try {
      response = await this.o.fetch(this.endpoints.me, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
    } catch {
      throw new OfflineError('Microsoft cannot be reached. Check the internet connection.');
    }
    if (!response.ok) {
      if (response.status >= 500 || response.status === 429) {
        throw new OfflineError('Microsoft is busy. Try again soon.');
      }
      throw new OneDriveSignInCancelledError('Microsoft did not share the signed-in email address.');
    }
    const profile = (await response.json()) as { mail?: string | null; userPrincipalName?: string | null };
    const email = profile.mail || profile.userPrincipalName;
    if (!email)
      throw new OneDriveSignInCancelledError('Microsoft did not share the signed-in email address.');
    return email.toLowerCase();
  }

  private async tokenCall(form: Record<string, string>): Promise<TokenResponse> {
    if (!this.o.clientId) throw new OneDriveNotConfiguredError();
    const body = new URLSearchParams({ client_id: this.o.clientId, ...form });
    let response: Response;
    try {
      response = await this.o.fetch(this.endpoints.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch {
      throw new OfflineError('Microsoft cannot be reached. Check the internet connection.');
    }
    if (response.ok) return (await response.json()) as TokenResponse;
    if (response.status === 400 || response.status === 401) {
      if (form['grant_type'] === 'refresh_token') throw this.expired();
      throw new OneDriveSignInCancelledError('Microsoft refused the sign-in. Try again.');
    }
    if (response.status >= 500 || response.status === 429) {
      throw new OfflineError('Microsoft is busy. Try again soon.');
    }
    throw new Error(`Microsoft sign-in failed (status ${response.status}).`);
  }
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}
