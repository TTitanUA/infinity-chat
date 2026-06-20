import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@app': resolve(__dirname, 'packages/web/src/app'),
      '@features': resolve(__dirname, 'packages/web/src/features'),
      '@main': resolve(__dirname, 'packages/server/src'),
      '@preload': resolve(__dirname, 'src/preload'),
      '@shared': resolve(__dirname, 'packages/shared/src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['./tests/setup/vitest.setup.ts'],
  },
});
