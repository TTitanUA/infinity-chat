import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/',
      '**/out/',
      '**/dist/',
      '**/coverage/',
      '**/.vite/',
      '**/.turbo/',
      '**/.cache/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      'electron.vite.config.ts',
      'vitest.config.ts',
      'docker/**/*.mjs',
      'scripts/**/*.mjs',
      'src/main/**/*.ts',
      'packages/server/src/**/*.ts',
      'packages/story-cli/src/**/*.ts',
      'packages/story-mcp/src/**/*.ts',
      'src/preload/**/*.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: [
      'packages/web/src/app/**/*.{ts,tsx}',
      'packages/web/src/features/**/*.{ts,tsx}',
      'packages/shared/src/**/*.{ts,tsx}',
    ],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
);
