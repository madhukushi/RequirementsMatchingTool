import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { localModel } from '../../../src/main/ai/OllamaProvider';

export interface ChatBody {
  model: string;
  messages: { role: string; content: string }[];
  format: { properties: { sources: { items: { enum: string[] } } } };
}

/** A stand-in for Ollama on a real local address. `reply` makes the JSON text the AI would send. */
export async function startFakeOllama(reply: (body: ChatBody) => string | Promise<string>) {
  const state = { hasModel: true, pullFails: false, chats: [] as ChatBody[] };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d: Buffer) => (raw += d.toString()));
    req.on('end', () => {
      void (async () => {
        if (req.url === '/api/tags') {
          res.end(JSON.stringify({ models: state.hasModel ? [{ name: localModel }] : [] }));
        } else if (req.url === '/api/chat') {
          const body = JSON.parse(raw) as ChatBody;
          state.chats.push(body);
          res.end(JSON.stringify({ message: { role: 'assistant', content: await reply(body) }, done: true }));
        } else if (req.url === '/api/pull') {
          res.write('{"status":"pulling manifest"}\n{"status":"pulling","total":200,"comp');
          res.write('leted":100}\n');
          if (state.pullFails) return res.end('{"error":"no space left on device"}\n');
          state.hasModel = true;
          res.end('{"status":"success"}\n');
        } else res.writeHead(404).end();
      })();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    state,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
