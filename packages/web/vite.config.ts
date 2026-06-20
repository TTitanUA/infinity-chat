import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Standalone Vite SPA build of the renderer. Mirrors the electron-vite `renderer`
// block (same root + aliases + entry html) so the browser SPA and the Electron
// renderer build from the same source. The SPA source currently lives in
// src/app + src/features (relocation into packages/web/src is deferred to Э6);
// this config consumes it in place.
const repoRoot = resolve(__dirname, '../..');

export default defineConfig({
  root: repoRoot,
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@app': resolve(repoRoot, 'src/app'),
      '@features': resolve(repoRoot, 'src/features'),
      '@shared': resolve(repoRoot, 'packages/shared/src'),
    },
  },
  build: {
    outDir: resolve(repoRoot, 'packages/web/dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(repoRoot, 'src/app/index.html'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
