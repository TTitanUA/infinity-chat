import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Standalone Node build of the backend server. Vite (not electron-vite) is used
// because it natively inlines `?raw` SQL migration imports and resolves the
// @main/@shared path aliases — making the server portable to plain Node/Docker.
// node_modules dependencies are externalised (default in SSR build); only our
// own source + the inlined SQL end up in the bundle.
export default defineConfig({
  resolve: {
    alias: {
      '@main': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, '../shared/src'),
    },
  },
  build: {
    ssr: resolve(__dirname, 'src/http/index.ts'),
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: {
      output: {
        entryFileNames: 'index.js',
        format: 'es',
      },
    },
  },
});
