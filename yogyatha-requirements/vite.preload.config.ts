import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Preload script. The renderer is sandboxed, so this must be one file that only requires "electron".
export default defineConfig({
  build: {
    outDir: resolve(__dirname, 'dist/preload'),
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    lib: { entry: resolve(__dirname, 'src/preload/index.ts'), formats: ['cjs'], fileName: () => 'index.js' },
    rollupOptions: { external: ['electron'] },
  },
});
