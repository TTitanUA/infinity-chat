import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

const nodeAliases = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@main': resolve(__dirname, 'src/main'),
  '@preload': resolve(__dirname, 'src/preload'),
};

const rendererAliases = {
  '@app': resolve(__dirname, 'src/app'),
  '@features': resolve(__dirname, 'src/features'),
  '@shared': resolve(__dirname, 'src/shared'),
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
          'workers/file-ingestion-worker': resolve(
            __dirname,
            'src/workers/file-ingestion-worker.ts',
          ),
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
    root: '.',
    base: './',
    resolve: {
      alias: rendererAliases,
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/app/index.html'),
        },
      },
    },
  },
});
