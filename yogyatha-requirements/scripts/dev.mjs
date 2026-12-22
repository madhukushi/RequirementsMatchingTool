// Starts the Vite dev server for the renderer, builds main and preload in watch mode, then launches Electron.
import { spawn } from 'node:child_process';
import { createServer, build } from 'vite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const server = await createServer();
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5173/';

for (const config of ['vite.main.config.ts', 'vite.preload.config.ts']) {
  await build({ configFile: config, build: { watch: {} }, logLevel: 'warn' });
}

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});
child.on('exit', async () => {
  await server.close();
  process.exit(0);
});
