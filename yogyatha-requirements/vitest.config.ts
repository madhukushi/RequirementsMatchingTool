import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __DEMO_MODE__: 'true' },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}'],
  },
});
