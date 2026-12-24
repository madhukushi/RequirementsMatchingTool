import { shell } from 'electron';
import { googleEndpoints, type FetchLike, type GoogleEndpoints } from './GoogleHttp';

export interface GoogleSettings {
  clientId: string | undefined;
  clientSecret: string | undefined;
  endpoints: GoogleEndpoints;
  fetch: FetchLike;
  openUrl: (url: string) => Promise<void>;
  /** Test copies sign in to Google even though sample data is allowed. */
  preferGoogle: boolean;
}

/**
 * Where to sign in and where Google is. In a release build this is always the real Google. The end-to-end tests
 * (a build that is not a release) can point it at a fake Google on this computer with YOGYATHA_TEST_GOOGLE_URL.
 */
export function googleSettings(): GoogleSettings {
  const testUrl = __DEMO_MODE__ ? process.env['YOGYATHA_TEST_GOOGLE_URL'] : undefined;
  if (testUrl) {
    const email = process.env['YOGYATHA_TEST_GOOGLE_EMAIL'];
    return {
      clientId: 'test-client',
      clientSecret: undefined,
      endpoints: {
        sheets: `${testUrl}/sheets/v4/spreadsheets`,
        drive: `${testUrl}/drive/v3`,
        upload: `${testUrl}/upload/drive/v3`,
        authorize: `${testUrl}/auth`,
        token: `${testUrl}/token`,
        userinfo: `${testUrl}/userinfo`,
      },
      fetch: (url, init) => fetch(url, init),
      // No browser in a test: ask the fake sign-in page, which sends the answer straight back to the app.
      openUrl: async (url) => {
        const u = new URL(url);
        if (email) u.searchParams.set('login_hint', email);
        await fetch(u);
      },
      preferGoogle: process.env['YOGYATHA_STORAGE'] === 'google',
    };
  }
  return {
    clientId: process.env['YOGYATHA_GOOGLE_CLIENT_ID'] || __GOOGLE_CLIENT_ID__ || undefined,
    clientSecret: process.env['YOGYATHA_GOOGLE_CLIENT_SECRET'] || __GOOGLE_CLIENT_SECRET__ || undefined,
    endpoints: googleEndpoints,
    fetch: (url, init) => fetch(url, init),
    openUrl: async (url) => {
      // Only Google's own sign-in page is ever opened from here.
      if (!url.startsWith(`${googleEndpoints.authorize}?`))
        throw new Error('Refused to open an unexpected address.');
      await shell.openExternal(url);
    },
    preferGoogle: process.env['YOGYATHA_STORAGE'] === 'google',
  };
}
