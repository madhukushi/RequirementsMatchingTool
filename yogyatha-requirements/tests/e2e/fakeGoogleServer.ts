import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FakeGoogle } from '../unit/helpers/fakeGoogle';

/** The fake Google from the unit tests, behind a real local web server, so a running app can talk to it. */
export async function startFakeGoogle(): Promise<{
  fake: FakeGoogle;
  url: string;
  close: () => Promise<void>;
}> {
  const fake = new FakeGoogle();
  let url = '';
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
      const method = req.method ?? 'GET';
      fake
        .fetch(`https://fake.google${req.url ?? '/'}`, {
          method,
          headers,
          ...(method === 'GET' || method === 'DELETE' ? {} : { body }),
        })
        .then(async (r) => {
          const out: Record<string, string> = {};
          // A large file is sent to an address Google hands out, which has to lead back here.
          r.headers.forEach((v, k) => (out[k] = v.replace('https://fake.google', url)));
          res.writeHead(r.status, out).end(Buffer.from(await r.arrayBuffer()));
        })
        .catch(() => {
          // A lost connection: the app sees its request fail, as it would with no internet.
          req.socket.destroy();
        });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { fake, url, close: () => new Promise((resolve) => server.close(() => resolve())) };
}
