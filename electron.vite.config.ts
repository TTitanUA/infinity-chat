import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

const nodeAliases = {
  '@shared': resolve(__dirname, 'packages/shared/src'),
  '@main': resolve(__dirname, 'packages/server/src'),
};

const rendererAliases = {
  '@app': resolve(__dirname, 'packages/web/src/app'),
  '@features': resolve(__dirname, 'packages/web/src/features'),
  '@shared': resolve(__dirname, 'packages/shared/src'),
};

export default defineConfig({
  main: {
    resolve: {
      alias: nodeAliases,
    },
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
        },
      },
    },
  },
  preload: {
    resolve: {
      alias: nodeAliases,
    },
    build: {
      externalizeDeps: false,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
        },
        output: {
          entryFileNames: '[name].js',
          format: 'cjs',
        },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'packages/web'),
    base: './',
    // Project port convention: 170xx dev / 171xx dev-manual (default 17000;
    // the manual flow overrides via INFINITY_WEB_PORT). Keeps the shell renderer
    // dev origin aligned with the dev server's CORS allow-list.
    server: {
      port: Number(process.env.INFINITY_WEB_PORT ?? 17000),
      strictPort: true,
    },
    resolve: {
      alias: rendererAliases,
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'packages/web/src/app/index.html'),
        },
      },
    },
  },
});
