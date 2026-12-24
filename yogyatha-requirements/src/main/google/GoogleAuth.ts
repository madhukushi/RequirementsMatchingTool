import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OfflineError } from '../storage/StorageAdapter';
import { AuthExpiredError, type FetchLike, type GoogleEndpoints } from './GoogleHttp';

/** What is kept between runs. The refresh token is the secret: it goes through safeStorage and is never logged. */
export interface TokenSet {
  refreshToken: string;
  email: string;
}

export interface TokenStore {
  load(): TokenSet | null;
  save(tokens: TokenSet): void;
  clear(): void;
}

export class MemoryTokenStore implements TokenStore {
  private tokens: TokenSet | null = null;
  load(): TokenSet | null {
    return this.tokens;
  }
  save(tokens: TokenSet): void {
    this.tokens = tokens;
  }
  clear(): void {
    this.tokens = null;
  }
}

export class NotConfiguredError extends Error {
  readonly code = 'NOT_CONFIGURED';
  constructor() {
    super(
      'Google sign-in is not set up in this copy of the app. Ask the person who installed it for the sign-in settings.',
    );
    this.name = 'NotConfiguredError';
  }
}

export class SignInCancelledError extends Error {
  readonly code = 'CANCELLED';
  constructor(message = 'Sign-in was not finished.') {
    super(message);
    this.name = 'SignInCancelledError';
  }
}

/**
 * Drive and Sheets in full. "Drive file only" access is per app copy, so a second computer could not open the
 * Sheet or the photo folder the first one made. The app is meant to be published as Internal in the company's
 * Google Workspace (docs/07 decision 2), which allows this without a Google review.
 */
export const googleScopes = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
];

interface Options {
  clientId: string | undefined;
  /** Google gives desktop apps a "secret" that is not secret. It is kept in .env anyway, never in the code. */
  clientSecret?: string | undefined;
  endpoints: GoogleEndpoints;
  fetch: FetchLike;
  store: TokenStore;
  /** Opens the sign-in page in the person's own browser. */
  openUrl: (url: string) => Promise<void>;
  now?: () => number;
  /** How long to wait for the person to finish in the browser. */
  signInTimeoutMs?: number;
  /** Called whenever the saved sign-in turns out to be no longer valid. */
  onExpired?: () => void;
}

const b64url = (b: Buffer): string => b.toString('base64url');

const doneHtml = (ok: boolean): string =>
  `<!doctype html><meta charset="utf-8"><title>Yogyatha Requirements</title><body style="font-family:Segoe UI,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1 style="font-size:1.25rem">${
    ok ? 'You are signed in' : 'Sign-in did not finish'
  }</h1><p>${ok ? 'You can close this tab and go back to Yogyatha Requirements.' : 'Go back to Yogyatha Requirements and try again.'}</p>`;

/** Google sign-in with PKCE through the system browser and a loopback address (docs/04 section 5). */
export class GoogleAuth {
  private access: { token: string; expiresAt: number } | null = null;
  private pending: Server | null = null;
  private readonly now: () => number;

  constructor(private readonly o: Options) {
    this.now = o.now ?? Date.now;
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
    this.access = null;
    this.o.store.clear();
  }

  cancelSignIn(): void {
    this.pending?.close();
    this.pending = null;
  }

  async signIn(loginHint?: string): Promise<{ email: string }> {
    const clientId = this.o.clientId;
    if (!clientId) throw new NotConfiguredError();
    this.cancelSignIn();

    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(16));

    const { code, redirectUri } = await new Promise<{ code: string; redirectUri: string }>(
      (resolve, reject) => {
        const server = createServer((req, res) => {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          if (url.pathname !== '/callback') {
            res.writeHead(404).end();
            return;
          }
          const got = url.searchParams.get('code');
          const ok = !!got && url.searchParams.get('state') === state;
          res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' }).end(doneHtml(ok));
          clearTimeout(timer);
          server.close();
          this.pending = null;
          if (ok && got) resolve({ code: got, redirectUri: `http://127.0.0.1:${port}/callback` });
          else reject(new SignInCancelledError(url.searchParams.get('error') ?? 'Sign-in was not finished.'));
        });
        let port = 0;
        const timer = setTimeout(
          () => {
            server.close();
            this.pending = null;
            reject(new SignInCancelledError('Sign-in took too long. Try again.'));
          },
          this.o.signInTimeoutMs ?? 5 * 60_000,
        );
        timer.unref?.();
        server.on('close', () => clearTimeout(timer));
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
          port = (server.address() as AddressInfo).port;
          this.pending = server;
          const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: `http://127.0.0.1:${port}/callback`,
            response_type: 'code',
            scope: googleScopes.join(' '),
            code_challenge: challenge,
            code_challenge_method: 'S256',
            state,
            access_type: 'offline',
            prompt: 'consent',
          });
          if (loginHint) params.set('login_hint', loginHint);
          this.o.openUrl(`${this.o.endpoints.authorize}?${params.toString()}`).catch((err: unknown) => {
            server.close();
            reject(err instanceof Error ? err : new Error('The browser could not be opened.'));
          });
        });
      },
    );

    const tokens = await this.tokenCall({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
    if (!tokens.refresh_token)
      throw new SignInCancelledError('Google did not allow the app to stay signed in. Try again.');
    this.access = { token: tokens.access_token, expiresAt: this.now() + tokens.expires_in * 1000 };

    const info = await this.fetchJson<{ email?: string }>(this.o.endpoints.userinfo, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    if (!info.email) throw new SignInCancelledError('Google did not share the email address.');
    const email = info.email.toLowerCase();
    this.o.store.save({ refreshToken: tokens.refresh_token, email });
    return { email };
  }

  /** A valid access token. Refreshes when it is about to expire. `force` ignores the one in memory. */
  async accessToken(force = false): Promise<string> {
    if (!force && this.access && this.access.expiresAt - this.now() > 60_000) return this.access.token;
    const saved = this.o.store.load();
    if (!saved) throw this.expired();
    const tokens = await this.tokenCall({ grant_type: 'refresh_token', refresh_token: saved.refreshToken });
    this.access = { token: tokens.access_token, expiresAt: this.now() + tokens.expires_in * 1000 };
    return this.access.token;
  }

  private expired(): AuthExpiredError {
    this.o.onExpired?.();
    return new AuthExpiredError();
  }

  private async tokenCall(
    form: Record<string, string>,
  ): Promise<{ access_token: string; refresh_token?: string; expires_in: number }> {
    const clientId = this.o.clientId;
    if (!clientId) throw new NotConfiguredError();
    const body = new URLSearchParams({ client_id: clientId, ...form });
    if (this.o.clientSecret) body.set('client_secret', this.o.clientSecret);
    let res: Response;
    try {
      res = await this.o.fetch(this.o.endpoints.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch {
      throw new OfflineError('Google cannot be reached. Check the internet connection.');
    }
    if (res.ok)
      return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
    // invalid_grant: the refresh token was revoked, or a Testing-mode token passed its seven days.
    if (res.status === 400 || res.status === 401) {
      if (form['grant_type'] === 'refresh_token') {
        this.access = null;
        throw this.expired();
      }
      throw new SignInCancelledError('Google refused the sign-in. Try again.');
    }
    if (res.status >= 500 || res.status === 429) throw new OfflineError('Google is busy. Try again soon.');
    throw new Error(`Google sign-in failed (status ${res.status}).`);
  }

  private async fetchJson<T>(url: string, init: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await this.o.fetch(url, init);
    } catch {
      throw new OfflineError('Google cannot be reached. Check the internet connection.');
    }
    if (!res.ok) throw new SignInCancelledError('Google refused the request. Try again.');
    return (await res.json()) as T;
  }
}
