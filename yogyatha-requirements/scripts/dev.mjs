// Starts the Vite dev server for the renderer, builds main and preload in watch mode, then launches Electron.
import { spawn } from 'node:child_process';
import { createServer, build } from 'vite';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

// Electron ('.') and the Vite configs are found from the app folder, wherever this was started.
process.chdir(resolve(import.meta.dirname, '..'));

/**
 * Builds in watch mode and resolves once the first build is written to disk. In watch mode Vite's build() returns
 * before anything is built, so waiting for it alone would let Electron open with a missing or old preload script.
 */
async function firstBuild(name, configFile) {
  const watcher = await build({ configFile, build: { watch: {} }, logLevel: 'warn' });
  await new Promise((done, fail) => {
    watcher.on('event', (event) => {
      if (event.code === 'END') done();
      // Vite prints the details, here and on every later rebuild.
      else if (event.code === 'ERROR') fail(new Error(`The ${name} build failed (see above).`));
    });
  });
}

async function start() {
  const server = await createServer();
  await server.listen();
  await Promise.all([
    firstBuild('main', 'vite.main.config.ts'),
    firstBuild('preload', 'vite.preload.config.ts'),
  ]);

  const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5173/';
  const child = spawn(electronPath, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: url },
  });
  child.on('error', stop);
  child.on('exit', async (code, signal) => {
    if (code !== 0) console.error(`[dev] Electron stopped with ${signal ?? `exit code ${code}`}.`);
    await server.close();
    process.exit(code ?? 1);
  });
}

function stop(err) {
  console.error(`[dev] Electron was not started. ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}

start().catch(stop);
