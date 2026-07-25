import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Standalone Vite SPA build of the renderer. Mirrors the electron-vite `renderer`
// block (same root + aliases + entry html) so the browser SPA and the Electron
// renderer build from the same source. The SPA source lives in
// packages/web/src (app + features); this package is its own Vite root.
const root = __dirname;
const repoRoot = resolve(root, '../..');

// Project port convention: 170xx for dev, 171xx for dev-manual. The browser SPA
// dev server defaults to 17000; the manual flow overrides it to 17100 via env.
const devPort = Number(process.env.INFINITY_WEB_PORT ?? 17000);

export default defineConfig({
  root,
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@app': resolve(root, 'src/app'),
      '@features': resolve(root, 'src/features'),
      '@shared': resolve(repoRoot, 'packages/shared/src'),
    },
  },
  build: {
    outDir: resolve(root, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(root, 'index.html'),
    },
  },
  server: {
    port: devPort,
    strictPort: true,
    // Inside Docker the repo arrives as a Windows bind mount, where inotify
    // events never fire — the dockerised web service sets this flag to fall
    // back to polling so HMR keeps working. Host runs leave it unset.
    watch:
      process.env.INFINITY_WEB_POLL_WATCH === '1'
        ? { usePolling: true, interval: 300 }
        : undefined,
    // @shared + the index.css token import live outside this package root.
    fs: {
      allow: [repoRoot],
    },
  },
});
