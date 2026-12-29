import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Renderer (untrusted UI code).
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  define: { __DEMO_MODE__: JSON.stringify(process.env.YOGYATHA_RELEASE !== '1') },
  plugins: [
    react(),
    {
      // The strict CSP in index.html blocks Vite's inline dev scripts, so relax it for the dev server only.
      name: 'dev-csp',
      apply: 'serve',
      transformIndexHtml: (html: string) =>
        html.replace(
          /content="default-src[^"]*"/,
          "content=\"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws:\"",
        ),
    },
  ],
  build: { outDir: resolve(__dirname, 'dist/renderer'), emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
