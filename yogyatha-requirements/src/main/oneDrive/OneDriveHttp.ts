import { OfflineError } from '../storage/StorageAdapter';
import { OneDriveAuthExpiredError } from './OneDriveAuth';

export type OneDriveFetch = (url: string, init?: RequestInit) => Promise<Response>;

export class OneDriveApiError extends Error {
  readonly code = 'ONEDRIVE_API';
  constructor(
    readonly status: number,
    message = `Microsoft Graph answered with status ${status}.`,
  ) {
    super(message);
    this.name = 'OneDriveApiError';
  }
}

export interface OneDriveHttpOptions {
  fetch: OneDriveFetch;
  graphBase?: string;
  getToken: (force?: boolean) => Promise<string>;
  onUnauthorized?: () => OneDriveAuthExpiredError;
}

/** Graph transport. Credentials are attached only to the configured Graph origin and are never included in errors. */
export class OneDriveHttp {
  readonly graphBase: string;
  private readonly graphOrigin: string;

  constructor(private readonly o: OneDriveHttpOptions) {
    this.graphBase = (o.graphBase ?? 'https://graph.microsoft.com/v1.0').replace(/\/+$/, '');
    this.graphOrigin = new URL(this.graphBase).origin;
  }

  async request(
    method: string,
    url: string,
    body?: BodyInit | null,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    if (new URL(url).origin !== this.graphOrigin) {
      throw new Error('Microsoft Graph request used an unexpected host.');
    }
    let forced = false;
    for (;;) {
      const token = await this.o.getToken(forced);
      let response: Response;
      try {
        response = await this.o.fetch(url, {
          method,
          body: body ?? null,
          headers: { authorization: `Bearer ${token}`, ...headers },
        });
      } catch {
        throw new OfflineError('Microsoft cannot be reached. Check the internet connection.');
      }
      if (response.ok) return response;
      if (response.status === 401 && !forced) {
        forced = true;
        continue;
      }
      if (response.status === 401) {
        throw this.o.onUnauthorized?.() ?? new OneDriveAuthExpiredError();
      }
      if (response.status === 408 || response.status === 429 || response.status >= 500) {
        throw new OfflineError('Microsoft is busy. The change will be tried again.');
      }
      throw new OneDriveApiError(response.status);
    }
  }

  async json<T>(
    method: string,
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const response = await this.request(
      method,
      url,
      body === undefined ? null : JSON.stringify(body),
      body === undefined ? headers : { 'content-type': 'application/json', ...headers },
    );
    const text = await response.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  async bytes(
    method: string,
    url: string,
    body?: Buffer,
    headers: Record<string, string> = {},
  ): Promise<Buffer> {
    const response = await this.request(
      method,
      url,
      body ? new Uint8Array(body) : null,
      body ? { 'content-type': 'application/octet-stream', ...headers } : headers,
    );
    return Buffer.from(await response.arrayBuffer());
  }
}
