import { OfflineError } from '../storage/StorageAdapter';

/** Where Google's services live. Tests point these at a fake server (see testHooks.ts). */
export interface GoogleEndpoints {
  sheets: string;
  drive: string;
  upload: string;
  authorize: string;
  token: string;
  userinfo: string;
}

export const googleEndpoints: GoogleEndpoints = {
  sheets: 'https://sheets.googleapis.com/v4/spreadsheets',
  drive: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  userinfo: 'https://openidconnect.googleapis.com/v1/userinfo',
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** The sign-in is no longer valid (for example a Testing-mode token that expired). The person must sign in again. */
export class AuthExpiredError extends Error {
  readonly code = 'AUTH_EXPIRED';
  constructor(message = 'Sign in with Google again to continue.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

export class GoogleApiError extends Error {
  readonly code = 'GOOGLE_API';
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
}

interface Options {
  fetch: FetchLike;
  /** Returns a valid access token. `force` asks for a new one because the last one was refused. */
  getToken: (force?: boolean) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  /** Waits before retry 1, 2, 3 when Google says "too many requests". */
  backoffMs?: readonly number[];
  /** Called when Google keeps refusing the sign-in. */
  onAuthExpired?: () => void;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The only place that talks to Google over the network. Adds the token, retries quota errors, maps a lost connection to OfflineError. */
export class GoogleHttp {
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly backoff: readonly number[];

  constructor(private readonly opts: Options) {
    this.sleep = opts.sleep ?? defaultSleep;
    this.backoff = opts.backoffMs ?? [1000, 3000, 8000];
  }

  async request(
    method: string,
    url: string,
    body?: BodyInit | null,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    let forced = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.opts.getToken(forced);
      let res: Response;
      try {
        res = await this.opts.fetch(url, {
          method,
          body: body ?? null,
          headers: { authorization: `Bearer ${token}`, ...headers },
        });
      } catch {
        throw new OfflineError('Google cannot be reached. Check the internet connection.');
      }
      if (res.ok) return res;

      if (res.status === 401) {
        if (forced) {
          this.opts.onAuthExpired?.();
          throw new AuthExpiredError();
        }
        forced = true;
        continue;
      }
      const text = await res.text().catch(() => '');
      const quota = res.status === 429 || (res.status === 403 && /rate|quota/i.test(text));
      if ((quota || res.status >= 500) && attempt < this.backoff.length) {
        await this.sleep(this.backoff[attempt] ?? 1000);
        continue;
      }
      if (res.status >= 500 || quota)
        throw new OfflineError('Google is busy. The change will be tried again.');
      throw new GoogleApiError(res.status, apiMessage(res.status, text));
    }
  }

  async json<T>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await this.request(
      method,
      url,
      body === undefined ? null : JSON.stringify(body),
      body === undefined ? {} : { 'content-type': 'application/json' },
    );
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }
}

function apiMessage(status: number, text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // not JSON
  }
  return `Google answered with status ${status}.`;
}
