import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';

// Main process (trusted code), bundled to one CommonJS file.
export default defineConfig({
  // Sample data and the in-memory shared database are only included when this is true (not in a release build).
  define: { __DEMO_MODE__: JSON.stringify(process.env.YOGYATHA_RELEASE !== '1') },
  build: {
    outDir: resolve(__dirname, 'dist/main'),
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    lib: { entry: resolve(__dirname, 'src/main/index.ts'), formats: ['cjs'], fileName: () => 'index.js' },
    rollupOptions: {
      output: { codeSplitting: false },
      external: ['electron', 'better-sqlite3', 'exceljs', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
    },
  },
});
