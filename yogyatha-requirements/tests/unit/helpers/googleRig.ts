import { GoogleAuth, MemoryTokenStore } from '../../../src/main/google/GoogleAuth';
import { GoogleHttp } from '../../../src/main/google/GoogleHttp';
import { GoogleSheetsAdapter } from '../../../src/main/google/GoogleSheetsAdapter';
import { FakeGoogle, fakeEndpoints } from './fakeGoogle';

/** Signs in without a person: "opens the browser" by asking the fake sign-in page, which sends the code back to the app. */
export function fakeBrowser(fake: FakeGoogle) {
  return async (url: string): Promise<void> => {
    const res = await fake.fetch(url);
    const back = res.headers.get('location');
    if (back) await fetch(back);
  };
}

export function makeAuth(fake: FakeGoogle, store = new MemoryTokenStore()) {
  return new GoogleAuth({
    clientId: 'test-client',
    endpoints: fakeEndpoints,
    fetch: fake.fetch,
    store,
    openUrl: fakeBrowser(fake),
  });
}

/** One signed-in computer connected to a Sheet. */
export async function makeGoogleRig(
  opts: { fake?: FakeGoogle; bookId?: string; folderId?: string; email?: string } = {},
) {
  const fake = opts.fake ?? new FakeGoogle();
  const bookId = opts.bookId ?? fake.createBook('Yogyatha Requirements');
  const folderId = opts.folderId ?? fake.createFolder('Yogyatha');
  const auth = makeAuth(fake);
  await auth.signIn(opts.email ?? 'owner@example.com');
  const sleeps: number[] = [];
  const http = new GoogleHttp({
    fetch: fake.fetch,
    getToken: (force) => auth.accessToken(force),
    sleep: async (ms) => void sleeps.push(ms),
  });
  let t = new Date('2026-12-22T09:00:00.000Z').getTime();
  const clock = () => new Date((t += 1000));
  const adapter = new GoogleSheetsAdapter({
    http,
    endpoints: fakeEndpoints,
    spreadsheetId: bookId,
    folderId,
    clock,
  });
  await adapter.connect();
  return { fake, bookId, folderId, auth, http, adapter, sleeps, clock };
}
