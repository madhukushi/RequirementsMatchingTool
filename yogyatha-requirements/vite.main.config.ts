import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';

// Main process (trusted code), bundled to one CommonJS file.
const env = loadEnv('production', __dirname, 'YOGYATHA_');

export default defineConfig({
  // Sample data and the in-memory shared database are only included when this is true (not in a release build).
  define: {
    __DEMO_MODE__: JSON.stringify(process.env.YOGYATHA_RELEASE !== '1'),
    __GOOGLE_CLIENT_ID__: JSON.stringify(process.env.YOGYATHA_GOOGLE_CLIENT_ID ?? env['YOGYATHA_GOOGLE_CLIENT_ID'] ?? ''),
    __GOOGLE_CLIENT_SECRET__: JSON.stringify(
      process.env.YOGYATHA_GOOGLE_CLIENT_SECRET ?? env['YOGYATHA_GOOGLE_CLIENT_SECRET'] ?? '',
    ),
    __MICROSOFT_CLIENT_ID__: JSON.stringify(
      process.env.YOGYATHA_MICROSOFT_CLIENT_ID ?? env['YOGYATHA_MICROSOFT_CLIENT_ID'] ?? '',
    ),
    __MICROSOFT_TENANT__: JSON.stringify(
      process.env.YOGYATHA_MICROSOFT_TENANT ?? env['YOGYATHA_MICROSOFT_TENANT'] ?? 'common',
    ),
  },
  build: {
    outDir: resolve(__dirname, 'dist/main'),
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    lib: { entry: resolve(__dirname, 'src/main/index.ts'), formats: ['cjs'], fileName: () => 'index.js' },
    rollupOptions: {
      output: { codeSplitting: false },
      external: [
        'electron',
        'better-sqlite3',
        'exceljs',
        'chokidar',
        'mammoth',
        'jszip',
        /^pdfjs-dist/,
        ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
    },
  },
});
