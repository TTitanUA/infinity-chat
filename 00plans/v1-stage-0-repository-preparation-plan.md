# Stage 0: Подготовка Репозитория И Правил Разработки Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Подготовить техническую основу Infinity Chat v1: Electron + React + TypeScript + electron-vite, базовую структуру директорий, правила разработки, lint/typecheck/test и безопасный preload boundary без бизнес-логики.

**Architecture:** Stage 0 создает минимальное desktop-приложение с тремя явными процессными зонами: `src/main` для Electron main process, `src/preload` для typed bridge и `src/app` для React renderer. Renderer не получает прямой Node.js-доступ; общие типы и утилиты живут в `src/shared`, а будущие фичи получают отдельную границу `src/features`. `electron-vite` настраивается через custom renderer input, потому что проектная структура использует `src/app/index.html`, а не дефолтный `src/renderer/index.html`.

**Tech Stack:** Electron, React, TypeScript, Vite/electron-vite, CSS Modules, CSS custom properties, ESLint flat config, Prettier, Vitest, React Testing Library, jsdom, npm.

---

## Источники И Решения

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 0: Подготовка репозитория и правил разработки`.
- Product source: `00docs/concept-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`.
- Design source: `00docs/design-v1.md`.
- Repository rule: вся документация остается в `00docs`, все планы остаются в `00plans`.
- Context7 check: `electron-vite` docs подтверждают quick-start `npm create @quick-start/electron@latest`, дефолтные entry points `src/main`, `src/preload`, `src/renderer`, а также custom structure через `renderer.root` и `build.rollupOptions.input`.

## File Structure

Создать или изменить следующие файлы:

- Create: `.editorconfig` - единые правила отступов, кодировки и переносов строк.
- Create: `.gitattributes` - нормализация line endings.
- Create: `.gitignore` - исключения для Node, Electron, build outputs и coverage.
- Create: `.npmrc` - закрепление exact dependency versions при установке.
- Create: `.nvmrc` - рекомендуемая Node.js major line для локальной разработки.
- Modify/Create: `package.json` - metadata, scripts, dependencies, Electron entry.
- Create: `package-lock.json` - lockfile после `npm install`.
- Create: `tsconfig.json` - project references.
- Create: `tsconfig.node.json` - TypeScript config для main/preload/workers/config.
- Create: `tsconfig.web.json` - TypeScript config для React renderer.
- Create: `electron.vite.config.ts` - electron-vite config с custom renderer input.
- Create: `eslint.config.js` - ESLint flat config для TS, React hooks и refresh.
- Create: `.prettierrc.json` - форматирование.
- Create: `.prettierignore` - исключения форматтера.
- Create: `vitest.config.ts` - Vitest/jsdom config.
- Create: `tests/setup/vitest.setup.ts` - setup для jest-dom.
- Create: `tests/smoke/stage0.test.ts` - минимальный smoke test test harness.
- Create: `src/types/env.d.ts` - process env typing для Electron/Vite.
- Create: `src/shared/lib/electron-api.ts` - общий typed contract preload bridge.
- Create: `src/shared/theme/tokens.css` - первые semantic tokens для Stage 0 shell.
- Create: `src/shared/ui/.gitkeep` - tracked boundary для future shared UI primitives.
- Create: `src/shared/i18n/.gitkeep` - tracked boundary для future i18n setup.
- Create: `src/features/.gitkeep` - tracked boundary для future features.
- Create: `src/workers/.gitkeep` - tracked boundary для future workers.
- Create: `src/preload/index.ts` - secure preload bridge через `contextBridge`.
- Create: `src/main/index.ts` - Electron lifecycle, window creation, IPC handlers.
- Create: `src/app/index.html` - renderer HTML entry.
- Create: `src/app/vite-env.d.ts` - Vite и `window.infinity` typings.
- Create: `src/app/main.tsx` - React entry.
- Create: `src/app/App.tsx` - минимальный renderer smoke UI.
- Create: `src/app/App.module.css` - CSS Module для smoke UI.
- Create: `src/app/index.css` - global reset и подключение theme tokens.
- Create: `migrations/.gitkeep` - tracked boundary для SQL-first migrations.
- Create: `00docs/development-rules-v1.md` - правила разработки для v1.
- Modify: `AGENTS.md` - ссылка на `00docs/development-rules-v1.md`.
- Modify: `README.md` - быстрый старт, scripts и Stage 0 status.

## Task 1: Repository Preflight

**Files:**

- Read: `AGENTS.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00docs/concept-v1.md`

- [x] **Step 1: Confirm current working directory**

Run:

```powershell
Get-Location
```

Expected: `F:\projects\infinity-chat`.

- [x] **Step 2: Inspect worktree state before editing**

Run:

```powershell
git status --short
```

Expected: no output. If output is present, list the changed files in the implementation notes and do not overwrite user edits without an explicit decision.

- [x] **Step 3: Create the implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-0-repository-preparation
```

Expected: branch `codex/v1-stage-0-repository-preparation` is created and checked out.

- [x] **Step 4: Read the project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00docs\concept-v1.md
```

Expected: all documents are readable as UTF-8 and confirm the Stage 0 scope: scaffolding, tooling, directory boundaries, dev rules, minimal Electron window.

## Task 2: Package Baseline And Dependency Rules

**Files:**

- Create: `.npmrc`
- Create: `.nvmrc`
- Modify/Create: `package.json`
- Create: `package-lock.json`

- [x] **Step 1: Initialize npm metadata**

Run:

```powershell
npm init -y
```

Expected: `package.json` exists.

- [x] **Step 2: Configure stable package metadata and scripts**

Run:

```powershell
npm pkg set name="infinity-chat"
npm pkg set version="0.1.0"
npm pkg set private=true
npm pkg set type="module"
npm pkg set main="./out/main/index.js"
npm pkg set description="Local-first desktop AI chat with long-term memory."
npm pkg set license="MIT"
npm pkg set engines.node=">=22.12.0"
npm pkg set engines.npm=">=10.0.0"
npm pkg set scripts.dev="electron-vite dev"
npm pkg set scripts.build="npm run typecheck && electron-vite build"
npm pkg set scripts.preview="electron-vite preview"
npm pkg set scripts.test="vitest run"
npm pkg set scripts.test:watch="vitest"
npm pkg set scripts.lint="eslint . --max-warnings=0"
npm pkg set scripts.typecheck="tsc --noEmit -p tsconfig.node.json && tsc --noEmit -p tsconfig.web.json"
npm pkg set scripts.format="prettier . --write"
npm pkg set scripts.format:check="prettier . --check"
```

Expected: `package.json` has the exact Stage 0 scripts required by the rough plan: `dev`, `build`, `test`, `lint`, `typecheck`.

- [x] **Step 3: Add npm install policy**

Create `.npmrc`:

```ini
save-exact=true
fund=false
audit=false
```

Create `.nvmrc`:

```text
22.12.0
```

Expected: future installs pin exact versions into `package.json` and `package-lock.json`.

- [x] **Step 4: Install runtime dependencies**

Run:

```powershell
npm install react react-dom
```

Expected: `react` and `react-dom` are listed under `dependencies`, with exact versions due to `.npmrc`.

- [x] **Step 5: Install development dependencies**

Run:

```powershell
npm install -D electron electron-vite vite typescript @vitejs/plugin-react @types/node @types/react @types/react-dom vitest jsdom @testing-library/react @testing-library/jest-dom eslint @eslint/js typescript-eslint eslint-plugin-react-hooks eslint-plugin-react-refresh globals prettier
```

Expected: `devDependencies` and `package-lock.json` are updated. No dependency should be added for Tailwind CSS.

- [x] **Step 6: Verify package scripts**

Run:

```powershell
npm run
```

Expected: output includes `dev`, `build`, `preview`, `test`, `test:watch`, `lint`, `typecheck`, `format`, `format:check`.

- [x] **Step 7: Commit package baseline**

Run:

```powershell
git add .npmrc .nvmrc package.json package-lock.json
git commit -m "chore: initialize node package baseline"
```

Expected: commit succeeds.

## Task 3: Repository Formatting And Source Control Rules

**Files:**

- Create: `.editorconfig`
- Create: `.gitattributes`
- Create: `.gitignore`
- Create: `.prettierrc.json`
- Create: `.prettierignore`

- [x] **Step 1: Add editor defaults**

Create `.editorconfig`:

```ini
root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
indent_style = space
indent_size = 2
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false
```

Expected: text files default to UTF-8, LF, two spaces.

- [x] **Step 2: Add git line-ending rules**

Create `.gitattributes`:

```gitattributes
* text=auto eol=lf
*.bat text eol=crlf
*.cmd text eol=crlf
*.ps1 text eol=crlf
*.png binary
*.jpg binary
*.jpeg binary
*.gif binary
*.webp binary
*.ico binary
```

Expected: source files normalize to LF and Windows script files keep CRLF.

- [x] **Step 3: Add ignore rules**

Create `.gitignore`:

```gitignore
node_modules/
out/
dist/
coverage/
.vite/
.turbo/
.cache/
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*
*.local
*.log
.env
.env.*
!.env.example
```

Expected: generated outputs and local environment files are ignored.

- [x] **Step 4: Add Prettier config**

Create `.prettierrc.json`:

```json
{
  "singleQuote": true,
  "semi": true,
  "trailingComma": "all",
  "printWidth": 100,
  "endOfLine": "lf"
}
```

Create `.prettierignore`:

```gitignore
node_modules/
out/
dist/
coverage/
package-lock.json
00docs/ui-ref/
```

Expected: formatter is deterministic and does not rewrite binary UI references.

- [x] **Step 5: Run format check**

Run:

```powershell
npm run format:check
```

Expected: the command may report unformatted new files at this point. Run `npm run format` once before the final Stage 0 verification.

- [x] **Step 6: Commit repository rules**

Run:

```powershell
git add .editorconfig .gitattributes .gitignore .prettierrc.json .prettierignore
git commit -m "chore: add repository formatting rules"
```

Expected: commit succeeds.

## Task 4: TypeScript And electron-vite Configuration

**Files:**

- Create: `tsconfig.json`
- Create: `tsconfig.node.json`
- Create: `tsconfig.web.json`
- Create: `src/types/env.d.ts`
- Create: `electron.vite.config.ts`

- [x] **Step 1: Create TypeScript project references**

Create `tsconfig.json`:

```json
{
  "files": [],
  "references": [
    {
      "path": "./tsconfig.node.json"
    },
    {
      "path": "./tsconfig.web.json"
    }
  ]
}
```

Expected: root config delegates typecheck to Node/Electron and renderer configs.

- [x] **Step 2: Create Node/Electron TypeScript config**

Create `tsconfig.node.json`:

```json
{
  "compilerOptions": {
    "composite": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "allowSyntheticDefaultImports": true,
    "ignoreDeprecations": "6.0",
    "noEmit": true,
    "tsBuildInfoFile": ".cache/tsconfig.node.tsbuildinfo",
    "types": ["node", "electron-vite/node"],
    "baseUrl": ".",
    "paths": {
      "@shared/*": ["src/shared/*"],
      "@main/*": ["src/main/*"],
      "@preload/*": ["src/preload/*"]
    }
  },
  "include": [
    "electron.vite.config.ts",
    "src/main/**/*.ts",
    "src/preload/**/*.ts",
    "src/shared/**/*.ts",
    "src/types/**/*.d.ts",
    "src/workers/**/*.ts"
  ]
}
```

Expected: main, preload, shared types and future workers are typechecked with strict TypeScript.

- [x] **Step 3: Create renderer TypeScript config**

Create `tsconfig.web.json`:

```json
{
  "compilerOptions": {
    "composite": true,
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "allowSyntheticDefaultImports": true,
    "ignoreDeprecations": "6.0",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "tsBuildInfoFile": ".cache/tsconfig.web.tsbuildinfo",
    "jsx": "react-jsx",
    "types": ["vite/client"],
    "baseUrl": ".",
    "paths": {
      "@app/*": ["src/app/*"],
      "@features/*": ["src/features/*"],
      "@shared/*": ["src/shared/*"]
    }
  },
  "include": [
    "src/app/**/*.ts",
    "src/app/**/*.tsx",
    "src/features/**/*.ts",
    "src/features/**/*.tsx",
    "src/shared/**/*.ts",
    "src/shared/**/*.tsx",
    "src/types/**/*.d.ts"
  ]
}
```

Expected: renderer, features and shared code compile under strict TypeScript without Node.js globals.

- [x] **Step 4: Add Electron/Vite env typing**

Create `src/types/env.d.ts`:

```ts
declare namespace NodeJS {
  interface ProcessEnv {
    readonly ELECTRON_RENDERER_URL?: string;
  }
}
```

Expected: `process.env.ELECTRON_RENDERER_URL` is typed for main process dev loading.

- [x] **Step 5: Add electron-vite config with custom renderer entry**

Create `electron.vite.config.ts`:

```ts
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
        },
      },
    },
  },
  preload: {
    resolve: {
      alias: nodeAliases,
    },
    plugins: [externalizeDepsPlugin()],
    build: {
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
```

Expected: electron-vite can locate main, preload and renderer even though renderer entry lives at `src/app/index.html`.

- [x] **Step 6: Run typecheck to expose missing source files**

Run:

```powershell
npm run typecheck
```

Expected: this can fail until Tasks 5 and 6 create source entries. The expected failure mentions missing source files rather than invalid TypeScript options.

- [x] **Step 7: Commit TypeScript and build config**

Run after Task 5 source files exist and typecheck passes:

```powershell
git add tsconfig.json tsconfig.node.json tsconfig.web.json src/types/env.d.ts electron.vite.config.ts
git commit -m "chore: configure typescript and electron-vite"
```

Expected: commit succeeds.

## Task 5: Secure Electron Main And Preload Baseline

**Files:**

- Create: `src/shared/lib/electron-api.ts`
- Create: `src/preload/index.ts`
- Create: `src/main/index.ts`

- [x] **Step 1: Create the shared preload API contract**

Create `src/shared/lib/electron-api.ts`:

```ts
export type AppInfo = {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
};

export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
};
```

Expected: main, preload and renderer can share the same bridge contract without exposing Electron internals.

- [x] **Step 2: Create secure preload bridge**

Create `src/preload/index.ts`:

```ts
import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronBridge } from '@shared/lib/electron-api';

const bridge: ElectronBridge = {
  ping: () => ipcRenderer.invoke('app:ping'),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
};

contextBridge.exposeInMainWorld('infinity', bridge);
```

Expected: renderer receives `window.infinity` only. It does not receive `ipcRenderer`, filesystem access or Node.js globals.

- [x] **Step 3: Create Electron main process**

Create `src/main/index.ts`:

```ts
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AppInfo } from '@shared/lib/electron-api';

const currentDir = dirname(fileURLToPath(import.meta.url));
const productionRendererPath = join(currentDir, '../renderer/src/app/index.html');

function isExpectedRendererUrl(url: string, rendererUrl: string | undefined): boolean {
  if (rendererUrl) {
    return new URL(url).origin === new URL(rendererUrl).origin;
  }

  return url === pathToFileURL(productionRendererPath).toString();
}

function openExternalHttpsUrl(url: string): void {
  if (url.startsWith('https://')) {
    void shell.openExternal(url);
  }
}

function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#12141a',
    webPreferences: {
      preload: join(currentDir, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalHttpsUrl(url);

    return { action: 'deny' };
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isExpectedRendererUrl(url, rendererUrl)) {
      return;
    }

    event.preventDefault();
    openExternalHttpsUrl(url);
  });

  if (rendererUrl) {
    void mainWindow.loadURL(rendererUrl);
  } else {
    void mainWindow.loadFile(productionRendererPath);
  }

  return mainWindow;
}

ipcMain.handle('app:ping', () => 'pong' as const);

ipcMain.handle('app:get-info', (): AppInfo => {
  return {
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
  };
});

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
```

Expected: app creates one Electron window and keeps renderer isolated from Node.js.

- [x] **Step 4: Verify no direct renderer IPC leak exists in the pre-renderer baseline**

Run:

```powershell
if (Test-Path src\app) {
  $files = Get-ChildItem -Path src\app -Recurse -File -Include *.ts,*.tsx
  foreach ($file in $files) {
    $content = Get-Content -Raw -Encoding UTF8 $file.FullName
    if ($content -match "ipcRenderer|require\\(|node:") {
      $file.FullName
    }
  }
}
```

Expected: no matches and no error if `src\app` does not exist yet. Task 5 runs before Task 6 creates renderer files, so this is a guarded pre-renderer scan. The full renderer/features/shared leak scan remains in Task 9 after renderer files exist.

- [x] **Step 5: Commit Electron baseline**

Run after typecheck passes:

```powershell
git add src/shared/lib/electron-api.ts src/preload/index.ts src/main/index.ts
git commit -m "chore: add secure electron baseline"
```

Expected: commit succeeds.

## Task 6: React Renderer And Required Directory Boundaries

**Files:**

- Create: `src/app/index.html`
- Create: `src/app/vite-env.d.ts`
- Create: `src/app/main.tsx`
- Create: `src/app/App.tsx`
- Create: `src/app/App.module.css`
- Create: `src/app/index.css`
- Create: `src/shared/theme/tokens.css`
- Create: `src/shared/ui/.gitkeep`
- Create: `src/shared/i18n/.gitkeep`
- Create: `src/features/.gitkeep`
- Create: `src/workers/.gitkeep`
- Create: `migrations/.gitkeep`

- [x] **Step 1: Create renderer HTML entry**

Create `src/app/index.html`:

```html
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://localhost:* ws://127.0.0.1:* http://localhost:*;"
    />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Infinity Chat</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/app/main.tsx"></script>
  </body>
</html>
```

Expected: renderer has an HTML entry under `src/app` and a restrictive Stage 0 CSP suitable for local dev.

- [x] **Step 2: Add renderer typings**

Create `src/app/vite-env.d.ts`:

```ts
/// <reference types="vite/client" />

import type { ElectronBridge } from '@shared/lib/electron-api';

declare global {
  interface Window {
    readonly infinity: ElectronBridge;
  }
}

export {};
```

Expected: TypeScript knows about `window.infinity`.

- [x] **Step 3: Add first theme tokens**

Create `src/shared/theme/tokens.css`:

```css
:root {
  --color-app-bg: #12141a;
  --color-surface: #1a1f2b;
  --color-surface-muted: #202638;
  --color-text: #d8deea;
  --color-text-muted: #8f98aa;
  --color-accent: #7aa2f7;
  --color-accent-muted: #2f3f66;
  --color-border: #2b3245;
  --color-success: #8ec07c;
  --font-sans:
    Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
```

Expected: Stage 0 shell uses semantic tokens instead of direct component colors.

- [x] **Step 4: Add global renderer CSS**

Create `src/app/index.css`:

```css
@import '../shared/theme/tokens.css';

* {
  box-sizing: border-box;
}

html,
body,
#root {
  min-width: 100%;
  min-height: 100%;
  margin: 0;
}

body {
  color: var(--color-text);
  background: var(--color-app-bg);
  font-family: var(--font-sans);
  text-rendering: optimizeLegibility;
}

button,
input,
textarea,
select {
  font: inherit;
}
```

Expected: renderer has stable global base styles.

- [x] **Step 5: Add CSS Module for the smoke shell**

Create `src/app/App.module.css`:

```css
.screen {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: 32px;
  background: var(--color-app-bg);
}

.panel {
  width: min(520px, 100%);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 28px;
  background: var(--color-surface);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.26);
}

.eyebrow {
  margin: 0 0 8px;
  color: var(--color-accent);
  font-size: 13px;
  font-weight: 600;
}

.title {
  margin: 0;
  font-size: 28px;
  font-weight: 650;
  letter-spacing: 0;
}

.description {
  margin: 14px 0 0;
  color: var(--color-text-muted);
  font-size: 15px;
  line-height: 1.6;
}

.status {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 22px;
  color: var(--color-text-muted);
  font-size: 14px;
}

.dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: var(--color-success);
  box-shadow: 0 0 18px rgba(142, 192, 124, 0.4);
}
```

Expected: smoke UI is calm and text-first. Stage 1 will replace it with the real shell.

- [x] **Step 6: Add React component**

Create `src/app/App.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import styles from './App.module.css';

type BridgeStatus = 'checking' | 'connected' | 'failed';

export function App(): JSX.Element {
  const [status, setStatus] = useState<BridgeStatus>('checking');

  useEffect(() => {
    let isMounted = true;

    window.infinity
      .ping()
      .then((result) => {
        if (isMounted) {
          setStatus(result === 'pong' ? 'connected' : 'failed');
        }
      })
      .catch(() => {
        if (isMounted) {
          setStatus('failed');
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const statusText =
    status === 'connected'
      ? 'Preload bridge работает'
      : status === 'failed'
        ? 'Preload bridge не отвечает'
        : 'Проверяем preload bridge';

  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="stage0-title">
        <p className={styles.eyebrow}>Stage 0</p>
        <h1 className={styles.title} id="stage0-title">
          Infinity Chat
        </h1>
        <p className={styles.description}>
          Репозиторий готовится к v1: Electron main process, безопасный preload bridge и React
          renderer уже соединены.
        </p>
        <p className={styles.status}>
          <span className={styles.dot} aria-hidden="true" />
          {statusText}
        </p>
      </section>
    </main>
  );
}
```

Expected: UI proves that React rendered and preload IPC responds.

- [x] **Step 7: Add React entry**

Create `src/app/main.tsx`:

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root was not found.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

Expected: renderer mounts under `#root`.

- [x] **Step 8: Track required empty boundaries**

Create empty marker files:

```text
src/shared/ui/.gitkeep
src/shared/i18n/.gitkeep
src/features/.gitkeep
src/workers/.gitkeep
migrations/.gitkeep
```

Expected: Stage 0 acceptance directory structure is visible in git.

- [x] **Step 9: Commit renderer and directory boundaries**

Run after typecheck passes:

```powershell
git add src/app src/shared/theme src/shared/ui src/shared/i18n src/features src/workers migrations
git commit -m "chore: add react renderer baseline"
```

Expected: commit succeeds.

## Task 7: ESLint And Vitest Harness

**Files:**

- Create: `eslint.config.js`
- Create: `vitest.config.ts`
- Create: `tests/setup/vitest.setup.ts`
- Create: `tests/smoke/stage0.test.ts`

- [x] **Step 1: Add ESLint flat config**

Create `eslint.config.js`:

```js
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['node_modules/', 'out/', 'dist/', 'coverage/', '.vite/', '.turbo/', '.cache/'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      'electron.vite.config.ts',
      'vitest.config.ts',
      'src/main/**/*.ts',
      'src/preload/**/*.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['src/app/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}', 'src/shared/**/*.{ts,tsx}'],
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
```

Expected: ESLint covers Node/Electron and renderer files without allowing warnings in CI-style checks.

- [x] **Step 2: Add Vitest config**

Create `vitest.config.ts`:

```ts
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@app': resolve(__dirname, 'src/app'),
      '@features': resolve(__dirname, 'src/features'),
      '@shared': resolve(__dirname, 'src/shared'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['./tests/setup/vitest.setup.ts'],
  },
});
```

Expected: tests can import React components and shared code with the same aliases as renderer.

- [x] **Step 3: Add Vitest setup file**

Create `tests/setup/vitest.setup.ts`:

```ts
import '@testing-library/jest-dom/vitest';
```

Expected: component tests can use jest-dom matchers starting in Stage 1.

- [x] **Step 4: Add empty smoke test**

Create `tests/smoke/stage0.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

describe('stage 0 test harness', () => {
  it('runs Vitest successfully', () => {
    expect(true).toBe(true);
  });
});
```

Expected: Stage 0 has the empty Vitest test required by the rough plan.

- [x] **Step 5: Run test harness**

Run:

```powershell
npm run test
```

Expected: one test file passes.

- [x] **Step 6: Run lint**

Run:

```powershell
npm run lint
```

Expected: lint passes with zero warnings.

- [x] **Step 7: Commit lint and test harness**

Run:

```powershell
git add eslint.config.js vitest.config.ts tests
git commit -m "chore: add lint and test harness"
```

Expected: commit succeeds.

## Task 8: Development Rules Documentation

**Files:**

- Create: `00docs/development-rules-v1.md`
- Modify: `AGENTS.md`
- Modify: `README.md`

- [x] **Step 1: Create development rules document**

Create `00docs/development-rules-v1.md`:

```markdown
# Infinity Chat v1 Development Rules

## Repository Layout

- Product and technical documentation lives in `00docs`.
- Implementation plans live in `00plans`.
- Electron main process code lives in `src/main`.
- Preload bridge code lives in `src/preload`.
- React renderer code starts in `src/app`.
- Shared renderer/domain utilities live in `src/shared`.
- Feature code lives in `src/features/<feature-name>`.
- Long-running or heavy work belongs in `src/workers` or a future Electron utility process boundary.
- SQL-first migrations live in `migrations`.

## Package Manager

- Use npm.
- Commit `package-lock.json`.
- Keep `.npmrc` with `save-exact=true`.
- Do not add Tailwind CSS to v1 unless the technical spec is explicitly changed.

## Electron Security

- Renderer code must not import `electron`, `node:*`, `fs`, `path`, or `ipcRenderer`.
- Renderer code talks to the backend only through the typed API exposed from `src/preload`.
- `BrowserWindow` must keep `contextIsolation: true` and `nodeIntegration: false`.
- New IPC handlers must validate renderer input before touching filesystem, database, provider adapters, or OS APIs.

## TypeScript

- Keep `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` enabled.
- Shared types that cross process boundaries live in `src/shared`.
- Avoid `any`; use `unknown` plus narrowing when input is untrusted.

## UI And Styling

- Use CSS Modules for component styles.
- Use semantic CSS custom properties from `src/shared/theme`.
- Do not hardcode repeated colors inside components when a token exists.
- Keep v1 UI aligned with `00docs/design-v1.md`: no permanent sidebars, no dashboard grid, no decorative hero page.

## Testing

- Unit and component tests use Vitest.
- Component tests use React Testing Library.
- Each stage must end with `npm run typecheck`, `npm run lint`, and `npm run test`.
- When a stage adds user-facing Electron behavior, run `npm run dev` and verify the window manually until Playwright is introduced.

## Documentation

- Update `00docs` when an architecture or workflow rule changes.
- Update the relevant file in `00plans` when execution reveals a missing task or changed acceptance criterion.
```

Expected: Stage 0 creates a single rules document for future contributors.

- [x] **Step 2: Link rules from AGENTS.md**

Modify `AGENTS.md` to:

```markdown
# Инструкции для Codex

## Структура проекта

- Вся проектная документация хранится в `00docs`.
- Все планы работ, этапы и implementation plans хранятся в `00plans`.
- Перед реализацией этапов v1 сверяйся с `00docs/development-rules-v1.md`.
```

Expected: agents see the development rules before implementing later stages.

- [x] **Step 3: Update README**

Modify `README.md` to:

````markdown
# Infinity Chat

Local-first desktop AI chat with long-term memory, built for long conversations, projects, files, RAG and future roleplay/story modes.

## Development

Requirements:

- Node.js `>=22.12.0`
- npm `>=10.0.0`

Install dependencies:

```powershell
npm install
```
````

Run the Electron app in development mode:

```powershell
npm run dev
```

Validate Stage 0:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

## Project Documents

- Product concept: `00docs/concept-v1.md`
- Technical spec: `00docs/technical-spec-v1.md`
- Design direction: `00docs/design-v1.md`
- Rough implementation plan: `00plans/v1-rough-implementation-plan.md`
- Development rules: `00docs/development-rules-v1.md`

````

Expected: a new contributor can install, run and verify the Stage 0 app from README.

- [x] **Step 4: Commit documentation**

Run:

```powershell
git add 00docs/development-rules-v1.md AGENTS.md README.md
git commit -m "docs: add development rules"
````

Expected: commit succeeds.

## Task 9: Stage 0 Verification

**Files:**

- Verify: all files created or modified by Tasks 2-8.

- [x] **Step 1: Format all supported files**

Run:

```powershell
npm run format
```

Expected: Prettier formats source/config/docs files without touching ignored generated outputs.

- [x] **Step 2: Run TypeScript typecheck**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [x] **Step 3: Run ESLint**

Run:

```powershell
npm run lint
```

Expected: command exits with code `0` and zero warnings.

- [x] **Step 4: Run Vitest**

Run:

```powershell
npm run test
```

Expected: `tests/smoke/stage0.test.ts` passes.

- [x] **Step 5: Run production build**

Run:

```powershell
npm run build
```

Expected: electron-vite builds main, preload and renderer into `out`.

- [x] **Step 6: Run the app in dev mode**

Run:

```powershell
npm run dev
```

Expected: an Electron window opens with the `Infinity Chat` Stage 0 screen and the status text `Preload bridge работает`.

- [x] **Step 7: Verify renderer has no direct Node/Electron imports**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|nodeIntegration|require\\(|from 'node:|from `"node:") {
    $file.FullName
  }
}
```

Expected: no matches in renderer or shared renderer code. If shared files need Node-specific utilities in a future stage, split them under an explicit main-only boundary.

- [x] **Step 8: Inspect final git status**

Run:

```powershell
git status --short
```

Expected: only intended formatting changes remain after commits. Commit the final formatting and verification changes.

- [x] **Step 9: Commit final Stage 0 verification fixes**

Run if formatting changed files after previous commits:

```powershell
git add .
git commit -m "chore: verify stage 0 scaffold"
```

Expected: final Stage 0 branch contains all scaffold, rules and verification changes.

## Acceptance Checklist

- [x] `npm run dev` opens an Electron window.
- [x] The window renders React content from `src/app`.
- [x] `window.infinity.ping()` returns `pong` through preload IPC.
- [x] `BrowserWindow` uses `contextIsolation: true`.
- [x] `BrowserWindow` uses `nodeIntegration: false`.
- [x] Renderer code does not import `electron`, `ipcRenderer`, Node built-ins or filesystem APIs.
- [x] `npm run typecheck` passes.
- [x] `npm run lint` passes with zero warnings.
- [x] `npm run test` passes.
- [x] `npm run build` passes.
- [x] Required directories exist: `src/app`, `src/shared/ui`, `src/shared/lib`, `src/shared/i18n`, `src/shared/theme`, `src/features`, `src/main`, `src/workers`, `src/preload`, `tests`, `migrations`.
- [x] `00docs/development-rules-v1.md` exists and is linked from `AGENTS.md`.
- [x] `README.md` documents install, dev and verification commands.

## Task 9 Verification Notes

- `npm run format`, `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` passed fresh on 2026-05-17.
- Bounded `npm run dev` smoke launched the renderer dev server on port `5173` and started project Electron processes, then stopped them; no project Electron process or port `5173` listener remained.
- Electron runtime was also probed through a temporary DevTools Protocol port after `npm run build`: the window loaded `src/app` output, rendered `Infinity Chat` / `Stage 0`, displayed `Preload bridge работает`, exposed `window.infinity`, returned `pong` from `window.infinity.ping()`, and kept `window.require` / `window.process` undefined.
- Task 9 fixed two verification issues found during runtime smoke: renderer production assets now use relative Vite paths for `file://` loading, and sandboxed preload is emitted as CommonJS so Electron can execute it.

## Risks And Mitigations

- Risk: quick-start defaults can push renderer into `src/renderer`, conflicting with the planned feature-based structure.
  Mitigation: use `electron.vite.config.ts` custom `renderer.root` and `rollupOptions.input` for `src/app/index.html`.

- Risk: Electron renderer accidentally gains Node or IPC access.
  Mitigation: keep `contextIsolation: true`, `nodeIntegration: false`, expose only `window.infinity`, and verify imports with `Select-String`.

- Risk: strict TypeScript feels noisy during scaffolding.
  Mitigation: enable strictness in Stage 0 so later domain code does not grow around loose contracts.

- Risk: dev rules become scattered between README, AGENTS and plans.
  Mitigation: make `00docs/development-rules-v1.md` the canonical rules document and keep `AGENTS.md` as a short pointer.

- Risk: dependency versions drift between machines.
  Mitigation: use npm, commit `package-lock.json`, keep `.npmrc` with `save-exact=true`.

## Self-Review

- Spec coverage: the plan covers Node/Electron initialization, TypeScript, electron-vite, formatting, linting, Vitest, required directories, npm scripts, dev-mode Electron window and secure preload rules from Stage 0.
- Architecture consistency: the plan follows `00docs/technical-spec-v1.md` by keeping renderer, main, preload, shared, features and workers as separate boundaries.
- UI consistency: the smoke screen is intentionally minimal, calm and not a landing page; real shell work remains assigned to Stage 1.
- Placeholder scan: the tasks use concrete file paths, commands, file contents and expected results.
- Type consistency: `ElectronBridge`, `AppInfo`, `window.infinity`, IPC channel names and aliases are consistent across main, preload, renderer, tests and configs.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-0-repository-preparation-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
