# Stage 1: UI Shell, Темы И Routing Implementation Plan

> **Post-migration note:** Stage 1 remains executable for shell/routing/UI concepts, but any health copy or fixture mentioning SQLite is historical. Current health UI must show Postgres, Qdrant, file-vault, providers, models and background jobs.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Заменить Stage 0 smoke UI на рабочий визуальный каркас Infinity Chat v1: Windows-style title bar, empty-canvas layout, Infinity Dark theme tokens, базовые Shared UI primitives, русскую i18n-основу и крупные routes через TanStack Router.

**Architecture:** Stage 1 остается renderer-first и не добавляет доменную persistence-логику. Electron main process получает только безопасные window-control IPC handlers для кастомного Windows-style title bar, preload расширяет typed bridge, а React renderer получает root shell, code-based TanStack Router с hash history для `file://` production build и статические route screens. Shared UI primitives живут в `src/shared/ui`, локализация в `src/shared/i18n`, theme tokens в `src/shared/theme`.

**Tech Stack:** Electron, React, TypeScript, CSS Modules, CSS custom properties, TanStack Router, i18next, react-i18next, lucide-react, Vitest, React Testing Library, npm.

---

## Источники И Зафиксированные Решения

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 1: UI shell, темы и routing`.
- Development rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`.
- Design source: `00docs/design-v1.md`.
- UI references:
  - `00docs/ui-ref/chat.png` - top bar, empty chat canvas, composer baseline.
  - `00docs/ui-ref/projects.png` - projects screen rhythm, centered list, compact filters.
  - `00docs/ui-ref/settings.png` - centered settings surface, tabs/segments, Basic/Advanced/Expert.
- Context7 check: `/tanstack/router` docs confirm code-based routes with `createRootRoute`, `createRoute`, `createRouter`, `RouterProvider`, `Outlet`, and custom `history`.
- Context7 check: `/tanstack/router` docs confirm `createHashHistory()` can be passed to `createRouter({ routeTree, history })`; use it because packaged Electron loads renderer through `file://` and cannot rely on server rewrites.
- Design decision: use code-based routes in `src/app/routing/routes.tsx`; do not introduce TanStack Router file-route generation in Stage 1.
- Design decision: route specs remain human-readable as `/projects/:projectId`, but TanStack Router route definitions use `$projectId` and `$sessionId`.
- Design decision: Stage 1 route screens are static UI scaffolds with user-facing copy through i18n. Data loading, setup workflow, projects persistence, settings persistence and health checks belong to later stages.
- Design decision: switch `BrowserWindow` to `frame: false` in Stage 1 so the custom Windows-style title bar owns minimize, maximize and close controls.

## File Structure

Create or modify these files:

- Modify: `package.json` - add Stage 1 dependencies.
- Modify: `package-lock.json` - lock Stage 1 dependencies.
- Modify: `src/main/index.ts` - frameless window and safe window-control IPC handlers.
- Modify: `src/preload/index.ts` - expose safe window controls through `window.infinity`.
- Modify: `src/shared/lib/electron-api.ts` - add typed window-control bridge.
- Modify: `src/app/vite-env.d.ts` - keep `window.infinity` aligned with bridge type.
- Modify: `src/app/main.tsx` - import i18n and render the router app.
- Replace: `src/app/App.tsx` - make it a thin RouterProvider wrapper.
- Delete: `src/app/App.module.css` - remove Stage 0 smoke panel styles after shell replacement.
- Modify: `src/app/index.css` - global reset, full-height app root, selection/focus base.
- Modify: `src/shared/theme/tokens.css` - expand semantic tokens for Infinity Dark.
- Create: `src/shared/theme/theme.ts` - theme ids and app-level theme attribute helper.
- Create: `src/shared/i18n/resources.ts` - Russian translation resources for Stage 1 shell and static routes.
- Create: `src/shared/i18n/i18n.ts` - i18next initialization.
- Create: `src/shared/i18n/index.ts` - i18n exports.
- Create: `src/shared/ui/primitives.tsx` - Stage 1 UI primitive components.
- Create: `src/shared/ui/primitives.module.css` - Stage 1 UI primitive styles.
- Create: `src/shared/ui/index.ts` - Shared UI barrel exports.
- Create: `src/app/shell/AppShell.tsx` - root empty-canvas layout.
- Create: `src/app/shell/AppShell.module.css` - root layout styles.
- Create: `src/app/shell/TitleBar.tsx` - Windows-style title bar.
- Create: `src/app/shell/TitleBar.module.css` - title bar styles and drag regions.
- Create: `src/app/routing/router.tsx` - router factory, hash history default and type registration.
- Create: `src/app/routing/routes.tsx` - code-based route tree.
- Create: `src/app/routing/routePaths.ts` - route path helpers for navigation and tests.
- Create: `src/features/setup/SetupScreen.tsx` - `/setup`.
- Create: `src/features/setup/SetupScreen.module.css`.
- Create: `src/features/health/HealthScreen.tsx` - `/health`.
- Create: `src/features/health/HealthScreen.module.css`.
- Create: `src/features/projects/ProjectsScreen.tsx` - `/` and `/projects`.
- Create: `src/features/projects/ProjectsScreen.module.css`.
- Create: `src/features/projects/NewProjectScreen.tsx` - `/projects/new`.
- Create: `src/features/projects/NewProjectScreen.module.css`.
- Create: `src/features/projects/ProjectScreen.tsx` - `/projects/:projectId`.
- Create: `src/features/projects/ProjectSessionScreen.tsx` - `/projects/:projectId/sessions/:sessionId`.
- Create: `src/features/projects/ProjectWorkspace.module.css`.
- Create: `src/features/settings/SettingsScreen.tsx` - `/settings`.
- Create: `src/features/settings/SettingsScreen.module.css`.
- Create: `tests/app/routing.test.tsx` - route rendering coverage.
- Create: `tests/app/shell.test.tsx` - title bar and shell coverage.
- Create: `tests/shared/ui-primitives.test.tsx` - Shared UI primitive coverage.

## Task 1: Stage Preflight And Dependencies

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: Confirm working directory**

Run:

```powershell
Get-Location
```

Expected: `F:\projects\infinity-chat`.

- [ ] **Step 2: Inspect worktree state before editing**

Run:

```powershell
git status --short
```

Expected: either no output or only changes already associated with the current Stage 1 work. If unrelated user edits exist, list them in implementation notes and do not overwrite them.

- [ ] **Step 3: Create the implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-1-ui-shell-theme-routing
```

Expected: branch `codex/v1-stage-1-ui-shell-theme-routing` is created and checked out. If the branch already exists, run `git switch codex/v1-stage-1-ui-shell-theme-routing` and continue only after confirming `git status --short`.

- [ ] **Step 4: Read required project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
```

Expected: instructions confirm npm, CSS Modules, semantic CSS variables, no Tailwind CSS, no permanent sidebars, no dashboard grid, no decorative hero page, and final verification with `typecheck`, `lint`, `test`, and `build`.

- [ ] **Step 5: Install Stage 1 runtime dependencies**

Run:

```powershell
npm install @tanstack/react-router i18next react-i18next lucide-react
```

Expected: `package.json` gains exact versions for `@tanstack/react-router`, `i18next`, `react-i18next`, and `lucide-react`; `package-lock.json` updates. Do not install Tailwind CSS or a component kit.

- [ ] **Step 6: Run a dependency sanity check**

Run:

```powershell
npm run typecheck
```

Expected: existing Stage 0 source still typechecks before Stage 1 code edits.

- [ ] **Step 7: Commit dependency baseline**

Run:

```powershell
git add package.json package-lock.json
git commit -m "chore: add stage 1 renderer dependencies"
```

Expected: commit succeeds.

## Task 2: Theme Tokens And Global Renderer Base

**Files:**

- Modify: `src/shared/theme/tokens.css`
- Create: `src/shared/theme/theme.ts`
- Modify: `src/app/index.css`

- [ ] **Step 1: Expand semantic Infinity Dark tokens**

Replace `src/shared/theme/tokens.css` with:

```css
:root,
:root[data-theme='infinity-dark'] {
  color-scheme: dark;
  --color-app-bg: #10141c;
  --color-app-bg-elevated: #141a24;
  --color-surface: #171d28;
  --color-surface-muted: #1d2533;
  --color-surface-raised: #202938;
  --color-border: #2c3547;
  --color-border-strong: #3b4760;
  --color-text: #d9dfeb;
  --color-text-muted: #96a0b3;
  --color-text-subtle: #687386;
  --color-accent: #6f8dff;
  --color-accent-strong: #8ea2ff;
  --color-accent-muted: #29365d;
  --color-on-accent: #ffffff;
  --color-success: #76c17a;
  --color-warning: #d6ac4a;
  --color-danger: #df6d6d;
  --color-info: #6aa8ff;
  --shadow-window: 0 28px 80px rgba(0, 0, 0, 0.34);
  --shadow-soft: 0 18px 44px rgba(0, 0, 0, 0.22);
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --top-bar-height: 52px;
  --content-max-width: 1120px;
  --chat-column-width: 720px;
  --font-sans:
    Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
```

Expected: components can use semantic tokens for backgrounds, borders, text, accents and status colors without repeated direct color literals.

- [ ] **Step 2: Add theme id helper**

Create `src/shared/theme/theme.ts`:

```ts
export const DEFAULT_THEME_ID = 'infinity-dark';

export type ThemeId = typeof DEFAULT_THEME_ID;

export function applyTheme(themeId: ThemeId = DEFAULT_THEME_ID): void {
  document.documentElement.dataset.theme = themeId;
}
```

Expected: future settings can switch theme by replacing a single helper; Stage 1 applies `data-theme="infinity-dark"`.

- [ ] **Step 3: Update global renderer CSS**

Replace `src/app/index.css` with:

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
  overflow: hidden;
  color: var(--color-text);
  background:
    radial-gradient(circle at 50% -20%, rgba(111, 141, 255, 0.08), transparent 36%),
    var(--color-app-bg);
  font-family: var(--font-sans);
  text-rendering: optimizeLegibility;
}

button,
input,
textarea,
select {
  font: inherit;
}

button {
  border: 0;
}

::selection {
  color: var(--color-text);
  background: rgba(111, 141, 255, 0.34);
}

:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}
```

Expected: app owns the viewport, uses calm Infinity Dark background, and keeps keyboard focus visible.

- [ ] **Step 4: Verify renderer base compiles**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [ ] **Step 5: Commit theme foundation**

Run:

```powershell
git add src/shared/theme src/app/index.css
git commit -m "feat: add infinity dark theme tokens"
```

Expected: commit succeeds.

## Task 3: Russian i18n Foundation

**Files:**

- Create: `src/shared/i18n/resources.ts`
- Create: `src/shared/i18n/i18n.ts`
- Create: `src/shared/i18n/index.ts`
- Modify: `src/app/main.tsx`

- [ ] **Step 1: Add Russian resources**

Create `src/shared/i18n/resources.ts`:

```ts
export const resources = {
  ru: {
    translation: {
      app: {
        name: 'Infinity Chat',
        projectFallback: 'Проект не выбран',
      },
      titleBar: {
        projectLabel: 'Проект',
        commandPalette: 'Ctrl+K',
        openSettings: 'Открыть настройки',
        minimize: 'Свернуть',
        maximize: 'Развернуть',
        restore: 'Восстановить',
        close: 'Закрыть',
        healthy: 'Система активна',
      },
      common: {
        cancel: 'Отмена',
        done: 'Готово',
        open: 'Открыть',
        newProject: 'Новый проект',
        search: 'Поиск',
        basic: 'Basic',
        advanced: 'Advanced',
        expert: 'Expert',
      },
      routes: {
        setup: {
          title: 'Первичная настройка',
          description: 'Короткий мастер подключит локальные данные, язык и базовый провайдер.',
          primaryAction: 'Начать настройку',
        },
        health: {
          title: 'Состояние приложения',
          description: 'Тихая проверка базы, провайдеров, моделей, embeddings и фоновых задач.',
        },
        projects: {
          title: 'Проекты',
          searchPlaceholder: 'Найти проект...',
          all: 'Все',
          chat: 'Chat',
          story: 'Story',
          roleplay: 'Roleplay',
          filter: 'Расширенные фильтры',
          emptyStatus: 'Требуется провайдер',
        },
        newProject: {
          title: 'Новый проект',
          description: 'Stage 1 фиксирует shell визарда. Создание Chat-проекта появится в Stage 5.',
        },
        project: {
          title: 'Проект',
          description:
            'Рабочее пространство проекта готово принять чатовый экран на следующих этапах.',
        },
        session: {
          title: 'Сессия',
          description: 'Маршрут сессии готов для будущего message runtime.',
        },
        settings: {
          title: 'Настройки',
          language: 'Язык интерфейса',
          languageValue: 'Русский',
          theme: 'Тема',
          themeValue: 'Infinity Dark',
          mode: 'Режим настроек',
          localData: 'Хранить данные локально',
          localDataDescription: 'Все данные остаются на этом устройстве',
          active: 'Активно',
          tabs: {
            general: 'Общие',
            providers: 'Провайдеры',
            models: 'Модели',
            memory: 'Память',
            interface: 'Интерфейс',
            expert: 'Эксперт',
          },
        },
      },
      composer: {
        placeholder: 'Напишите сообщение...',
        attach: 'Прикрепить',
        macros: 'Макросы',
        suggestions: 'Подсказки',
        send: 'Отправить',
      },
    },
  },
} as const;
```

Expected: all Stage 1 shell text has Russian i18n keys; no component hardcodes user-facing copy except route params and static sample data.

- [ ] **Step 2: Initialize i18next**

Create `src/shared/i18n/i18n.ts`:

```ts
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources } from './resources';

void i18n.use(initReactI18next).init({
  resources,
  lng: 'ru',
  fallbackLng: 'ru',
  interpolation: {
    escapeValue: false,
  },
  returnNull: false,
});

export { i18n };
```

Expected: translations are available synchronously for component tests and renderer startup.

- [ ] **Step 3: Add i18n barrel export**

Create `src/shared/i18n/index.ts`:

```ts
export { i18n } from './i18n';
export { resources } from './resources';
```

Expected: tests and future app providers can import i18n from a stable shared path.

- [ ] **Step 4: Load i18n at renderer entry**

Modify `src/app/main.tsx` to import i18n before rendering:

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';
import '@shared/i18n';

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

Expected: `useTranslation()` works in shell and route components.

- [ ] **Step 5: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [ ] **Step 6: Commit i18n foundation**

Run:

```powershell
git add src/shared/i18n src/app/main.tsx
git commit -m "feat: add russian i18n foundation"
```

Expected: commit succeeds.

## Task 4: Safe Window Controls For Custom Title Bar

**Files:**

- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`

- [ ] **Step 1: Extend the shared bridge contract**

Replace `src/shared/lib/electron-api.ts` with:

```ts
export type AppInfo = {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
};

export type WindowState = {
  readonly isMaximized: boolean;
};

export type WindowControlsBridge = {
  readonly minimize: () => Promise<void>;
  readonly toggleMaximize: () => Promise<WindowState>;
  readonly close: () => Promise<void>;
  readonly getState: () => Promise<WindowState>;
};

export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
};
```

Expected: renderer can invoke only the window actions needed by the title bar.

- [ ] **Step 2: Expose the new bridge methods in preload**

Replace `src/preload/index.ts` with:

```ts
import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronBridge } from '@shared/lib/electron-api';

const bridge: ElectronBridge = {
  ping: () => ipcRenderer.invoke('app:ping'),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    getState: () => ipcRenderer.invoke('window:get-state'),
  },
};

contextBridge.exposeInMainWorld('infinity', bridge);
```

Expected: preload still does not expose `ipcRenderer` directly.

- [ ] **Step 3: Make BrowserWindow frameless and add IPC handlers**

Modify `src/main/index.ts`:

```ts
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AppInfo, WindowState } from '@shared/lib/electron-api';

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

function getWindowState(window: BrowserWindow): WindowState {
  return {
    isMaximized: window.isMaximized(),
  };
}

function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    frame: false,
    show: false,
    backgroundColor: '#10141c',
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

function windowFromEvent(event: Electron.IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);

  if (!window) {
    throw new Error('Unable to resolve BrowserWindow for IPC event.');
  }

  return window;
}

ipcMain.handle('app:ping', () => 'pong' as const);

ipcMain.handle('app:get-info', (): AppInfo => {
  return {
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
  };
});

ipcMain.handle('window:minimize', (event): void => {
  windowFromEvent(event).minimize();
});

ipcMain.handle('window:toggle-maximize', (event): WindowState => {
  const window = windowFromEvent(event);

  if (window.isMaximized()) {
    window.unmaximize();
  } else {
    window.maximize();
  }

  return getWindowState(window);
});

ipcMain.handle('window:close', (event): void => {
  windowFromEvent(event).close();
});

ipcMain.handle('window:get-state', (event): WindowState => {
  return getWindowState(windowFromEvent(event));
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

Expected: Electron uses a frameless window and safe window-control IPC handlers scoped to the sender window.

- [ ] **Step 4: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [ ] **Step 5: Commit window control bridge**

Run:

```powershell
git add src/shared/lib/electron-api.ts src/preload/index.ts src/main/index.ts
git commit -m "feat: add safe window controls"
```

Expected: commit succeeds.

## Task 5: Shared UI Primitives

**Files:**

- Create: `src/shared/ui/primitives.tsx`
- Create: `src/shared/ui/primitives.module.css`
- Create: `src/shared/ui/index.ts`

- [ ] **Step 1: Create Stage 1 primitives**

Create `src/shared/ui/primitives.tsx`:

```tsx
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  JSX,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import styles from './primitives.module.css';

type ButtonVariant = 'primary' | 'secondary' | 'ghost';
type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: ButtonVariant;
};

export function Button({
  className,
  variant = 'secondary',
  type = 'button',
  ...props
}: ButtonProps): JSX.Element {
  return (
    <button
      className={[styles.button, styles[variant], className].filter(Boolean).join(' ')}
      type={type}
      {...props}
    />
  );
}

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly label: string;
  readonly tone?: 'normal' | 'danger';
};

export function IconButton({
  children,
  className,
  label,
  tone = 'normal',
  type = 'button',
  ...props
}: IconButtonProps): JSX.Element {
  return (
    <button
      aria-label={label}
      className={[styles.iconButton, styles[tone], className].filter(Boolean).join(' ')}
      title={label}
      type={type}
      {...props}
    >
      {children}
    </button>
  );
}

export type TextInputProps = InputHTMLAttributes<HTMLInputElement>;

export function TextInput({ className, ...props }: TextInputProps): JSX.Element {
  return <input className={[styles.textInput, className].filter(Boolean).join(' ')} {...props} />;
}

export type ComposerBaseProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  readonly leadingActions?: ReactNode;
  readonly trailingActions?: ReactNode;
};

export function ComposerBase({
  className,
  leadingActions,
  trailingActions,
  ...props
}: ComposerBaseProps): JSX.Element {
  return (
    <div className={[styles.composer, className].filter(Boolean).join(' ')}>
      <textarea className={styles.composerInput} rows={3} {...props} />
      <div className={styles.composerBar}>
        <div className={styles.composerActions}>{leadingActions}</div>
        <div className={styles.composerActions}>{trailingActions}</div>
      </div>
    </div>
  );
}

export type ModalSurfaceProps = {
  readonly children: ReactNode;
  readonly labelledBy: string;
  readonly className?: string;
};

export function ModalSurface({ children, className, labelledBy }: ModalSurfaceProps): JSX.Element {
  return (
    <section
      aria-labelledby={labelledBy}
      className={[styles.modalSurface, className].filter(Boolean).join(' ')}
    >
      {children}
    </section>
  );
}

export type Segment = {
  readonly id: string;
  readonly label: string;
};

export type SegmentedControlProps = {
  readonly ariaLabel: string;
  readonly segments: readonly Segment[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
};

export function SegmentedControl({
  ariaLabel,
  onSelect,
  segments,
  selectedId,
}: SegmentedControlProps): JSX.Element {
  return (
    <div aria-label={ariaLabel} className={styles.segments} role="tablist">
      {segments.map((segment) => (
        <button
          aria-selected={segment.id === selectedId}
          className={styles.segment}
          key={segment.id}
          onClick={() => onSelect(segment.id)}
          role="tab"
          type="button"
        >
          {segment.label}
        </button>
      ))}
    </div>
  );
}

export type BadgeProps = {
  readonly children: ReactNode;
  readonly tone?: StatusTone;
};

export function Badge({ children, tone = 'neutral' }: BadgeProps): JSX.Element {
  return <span className={[styles.badge, styles[tone]].join(' ')}>{children}</span>;
}

export type StatusDotProps = {
  readonly label: string;
  readonly tone?: StatusTone;
};

export function StatusDot({ label, tone = 'neutral' }: StatusDotProps): JSX.Element {
  return (
    <span
      aria-label={label}
      className={[styles.statusDot, styles[tone]].join(' ')}
      role="status"
      title={label}
    />
  );
}

export type StatusChipProps = {
  readonly children: ReactNode;
  readonly tone?: StatusTone;
};

export function StatusChip({ children, tone = 'neutral' }: StatusChipProps): JSX.Element {
  return (
    <span className={[styles.statusChip, styles[tone]].join(' ')}>
      <span className={styles.statusChipDot} aria-hidden="true" />
      {children}
    </span>
  );
}
```

Expected: Stage 1 has button, icon button, input, textarea/composer base, modal surface, segments, badge, status dot and status chip primitives.

- [ ] **Step 2: Add primitive styles**

Create `src/shared/ui/primitives.module.css` with token-only colors:

```css
.button,
.iconButton,
.textInput,
.composer,
.modalSurface,
.segment,
.badge,
.statusChip {
  color: var(--color-text);
}

.button,
.iconButton,
.segment {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-muted);
  cursor: default;
}

.button {
  min-height: 36px;
  padding: 0 16px;
  font-weight: 560;
}

.primary {
  border-color: var(--color-accent);
  background: linear-gradient(180deg, var(--color-accent-strong), var(--color-accent));
  color: var(--color-on-accent);
}

.secondary {
  background: var(--color-surface-muted);
}

.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--color-text-muted);
}

.iconButton {
  width: 34px;
  height: 34px;
  padding: 0;
  color: var(--color-text-muted);
}

.iconButton:hover,
.button:hover,
.segment:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.danger:hover {
  border-color: var(--color-danger);
  background: rgba(223, 109, 109, 0.14);
  color: var(--color-danger);
}

.textInput {
  min-height: 42px;
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 0 14px;
  background: rgba(16, 20, 28, 0.62);
}

.textInput::placeholder,
.composerInput::placeholder {
  color: var(--color-text-subtle);
}

.composer {
  width: min(var(--chat-column-width), 100%);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  padding: 12px;
  background: rgba(23, 29, 40, 0.86);
  box-shadow: var(--shadow-soft);
}

.composerInput {
  display: block;
  width: 100%;
  resize: none;
  border: 0;
  color: var(--color-text);
  background: transparent;
  line-height: 1.55;
  outline: none;
}

.composerBar {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
}

.composerActions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.modalSurface {
  width: min(960px, calc(100vw - 48px));
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  padding: 28px;
  background: rgba(23, 29, 40, 0.96);
  box-shadow: var(--shadow-window);
}

.segments {
  display: inline-grid;
  grid-auto-columns: minmax(88px, 1fr);
  grid-auto-flow: column;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.segment {
  min-height: 36px;
  border-width: 0 1px 0 0;
  border-radius: 0;
  background: rgba(23, 29, 40, 0.7);
}

.segment:last-child {
  border-right: 0;
}

.segment[aria-selected='true'] {
  background: var(--color-accent-muted);
  color: var(--color-accent-strong);
}

.badge,
.statusChip {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-xs);
  padding: 0 8px;
  color: var(--color-text-muted);
  background: rgba(23, 29, 40, 0.78);
  font-size: 13px;
}

.statusDot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--color-text-subtle);
}

.statusChip {
  gap: 8px;
}

.statusChipDot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: currentColor;
}

.success {
  color: var(--color-success);
}

.warning {
  color: var(--color-warning);
}

.danger {
  color: var(--color-danger);
}

.info {
  color: var(--color-info);
}

.neutral {
  color: var(--color-text-muted);
}
```

Expected: shared UI matches the quiet dark design and avoids permanent dashboard/card styling.

- [ ] **Step 3: Add Shared UI exports**

Create `src/shared/ui/index.ts`:

```ts
export {
  Badge,
  Button,
  ComposerBase,
  IconButton,
  ModalSurface,
  SegmentedControl,
  StatusChip,
  StatusDot,
  TextInput,
} from './primitives';
export type {
  BadgeProps,
  ButtonProps,
  ComposerBaseProps,
  IconButtonProps,
  ModalSurfaceProps,
  Segment,
  SegmentedControlProps,
  StatusChipProps,
  StatusDotProps,
  TextInputProps,
} from './primitives';
```

Expected: feature and shell components import primitives from `@shared/ui`.

- [ ] **Step 4: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [ ] **Step 5: Commit Shared UI primitives**

Run:

```powershell
git add src/shared/ui
git commit -m "feat: add shared ui primitives"
```

Expected: commit succeeds.

## Task 6: App Shell And Windows-Style Title Bar

**Files:**

- Create: `src/app/shell/AppShell.tsx`
- Create: `src/app/shell/AppShell.module.css`
- Create: `src/app/shell/TitleBar.tsx`
- Create: `src/app/shell/TitleBar.module.css`

- [ ] **Step 1: Create root app shell**

Create `src/app/shell/AppShell.tsx`:

```tsx
import type { JSX, ReactNode } from 'react';
import { TitleBar } from './TitleBar';
import styles from './AppShell.module.css';

export type AppShellProps = {
  readonly children: ReactNode;
};

export function AppShell({ children }: AppShellProps): JSX.Element {
  return (
    <div className={styles.shell}>
      <TitleBar />
      <main className={styles.canvas}>{children}</main>
    </div>
  );
}
```

Expected: all routes share one empty-canvas layout and one top bar.

- [ ] **Step 2: Add shell styles**

Create `src/app/shell/AppShell.module.css`:

```css
.shell {
  display: grid;
  grid-template-rows: var(--top-bar-height) minmax(0, 1fr);
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: transparent;
}

.canvas {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
}
```

Expected: no permanent sidebars are introduced.

- [ ] **Step 3: Create Windows-style title bar**

Create `src/app/shell/TitleBar.tsx`:

```tsx
import { Maximize2, Minus, Search, Settings, Square, X } from 'lucide-react';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { IconButton, StatusDot } from '@shared/ui';
import styles from './TitleBar.module.css';

export function TitleBar(): JSX.Element {
  const { t } = useTranslation();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    let mounted = true;

    window.infinity.windowControls.getState().then((state) => {
      if (mounted) {
        setIsMaximized(state.isMaximized);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  async function toggleMaximize(): Promise<void> {
    const state = await window.infinity.windowControls.toggleMaximize();
    setIsMaximized(state.isMaximized);
  }

  return (
    <header className={styles.titleBar}>
      <div className={styles.dragRegion}>
        <Link className={styles.brand} to="/projects">
          <span className={styles.logo} aria-hidden="true">
            ∞
          </span>
          <span>{t('app.name')}</span>
        </Link>
        <div className={styles.divider} aria-hidden="true" />
        <button className={styles.projectButton} type="button">
          {t('titleBar.projectLabel')}: {t('app.projectFallback')}
        </button>
        <StatusDot label={t('titleBar.healthy')} tone="success" />
      </div>
      <div className={styles.actions}>
        <Link className={styles.commandButton} to="/projects">
          <Search size={15} aria-hidden="true" />
          <span>{t('titleBar.commandPalette')}</span>
        </Link>
        <div className={styles.divider} aria-hidden="true" />
        <Link
          aria-label={t('titleBar.openSettings')}
          className={styles.settingsLink}
          title={t('titleBar.openSettings')}
          to="/settings"
        >
          <Settings size={18} aria-hidden="true" />
        </Link>
        <div className={styles.divider} aria-hidden="true" />
        <IconButton
          label={t('titleBar.minimize')}
          onClick={() => void window.infinity.windowControls.minimize()}
        >
          <Minus size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          label={isMaximized ? t('titleBar.restore') : t('titleBar.maximize')}
          onClick={() => void toggleMaximize()}
        >
          {isMaximized ? (
            <Maximize2 size={15} aria-hidden="true" />
          ) : (
            <Square size={14} aria-hidden="true" />
          )}
        </IconButton>
        <IconButton
          label={t('titleBar.close')}
          onClick={() => void window.infinity.windowControls.close()}
          tone="danger"
        >
          <X size={18} aria-hidden="true" />
        </IconButton>
      </div>
    </header>
  );
}
```

Expected: title bar exposes app title, project affordance, health dot, `Ctrl+K`, settings icon and Windows window controls.

- [ ] **Step 4: Add title bar styles**

Create `src/app/shell/TitleBar.module.css`:

```css
.titleBar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  height: var(--top-bar-height);
  border-bottom: 1px solid var(--color-border);
  background: rgba(16, 20, 28, 0.9);
  user-select: none;
}

.dragRegion {
  -webkit-app-region: drag;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 16px;
  padding: 0 18px;
}

.actions {
  -webkit-app-region: no-drag;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
}

.brand,
.commandButton,
.settingsLink,
.projectButton {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text);
  text-decoration: none;
}

.brand {
  min-width: max-content;
  font-weight: 650;
}

.logo {
  color: var(--color-accent-strong);
  font-size: 22px;
  line-height: 1;
}

.projectButton {
  min-width: 0;
  border: 0;
  padding: 0;
  overflow: hidden;
  background: transparent;
  color: var(--color-text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.commandButton {
  min-height: 32px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 0 10px;
  color: var(--color-text-muted);
  background: rgba(23, 29, 40, 0.78);
}

.settingsLink {
  width: 34px;
  height: 34px;
  justify-content: center;
  color: var(--color-text-muted);
}

.settingsLink:hover,
.commandButton:hover,
.brand:hover {
  color: var(--color-text);
}

.divider {
  width: 1px;
  height: 24px;
  background: var(--color-border);
}
```

Expected: draggable area works without making buttons draggable; controls remain compact.

- [ ] **Step 5: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: command can fail until Task 7 wires router imports. If it fails only because `@tanstack/react-router` `Link` has no route tree registration yet, continue to Task 7 and rerun.

- [ ] **Step 6: Commit shell after routing compiles**

Run after Task 7 typecheck passes:

```powershell
git add src/app/shell
git commit -m "feat: add empty canvas app shell"
```

Expected: commit succeeds.

## Task 7: TanStack Router And Static Route Screens

**Files:**

- Replace: `src/app/App.tsx`
- Delete: `src/app/App.module.css`
- Create: `src/app/routing/router.tsx`
- Create: `src/app/routing/routes.tsx`
- Create: `src/app/routing/routePaths.ts`
- Create: route screen files under `src/features`

- [ ] **Step 1: Add route path helpers**

Create `src/app/routing/routePaths.ts`:

```ts
export const routePaths = {
  home: '/',
  setup: '/setup',
  health: '/health',
  projects: '/projects',
  newProject: '/projects/new',
  project: (projectId: string) => `/projects/${projectId}`,
  session: (projectId: string, sessionId: string) => `/projects/${projectId}/sessions/${sessionId}`,
  settings: '/settings',
} as const;
```

Expected: tests and components use one route helper instead of duplicating string construction.

- [ ] **Step 2: Create route tree**

Create `src/app/routing/routes.tsx` with code-based TanStack routes:

```tsx
import { Outlet, createRoute, createRootRoute } from '@tanstack/react-router';
import type { JSX } from 'react';
import { AppShell } from '@app/shell/AppShell';
import { HealthScreen } from '@features/health/HealthScreen';
import { NewProjectScreen } from '@features/projects/NewProjectScreen';
import { ProjectScreen } from '@features/projects/ProjectScreen';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';
import { ProjectsScreen } from '@features/projects/ProjectsScreen';
import { SettingsScreen } from '@features/settings/SettingsScreen';
import { SetupScreen } from '@features/setup/SetupScreen';

function RootLayout(): JSX.Element {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export const rootRoute = createRootRoute({
  component: RootLayout,
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: ProjectsScreen,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  component: SetupScreen,
});

const healthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/health',
  component: HealthScreen,
});

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects',
  component: ProjectsScreen,
});

const newProjectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/new',
  component: NewProjectScreen,
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  component: function ProjectRoute() {
    const { projectId } = projectRoute.useParams();
    return <ProjectScreen projectId={projectId} />;
  },
});

const projectSessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/sessions/$sessionId',
  component: function ProjectSessionRoute() {
    const { projectId, sessionId } = projectSessionRoute.useParams();
    return <ProjectSessionScreen projectId={projectId} sessionId={sessionId} />;
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsScreen,
});

export const routeTree = rootRoute.addChildren([
  homeRoute,
  setupRoute,
  healthRoute,
  projectsRoute,
  newProjectRoute,
  projectRoute,
  projectSessionRoute,
  settingsRoute,
]);
```

Expected: all Stage 1 routes render inside `AppShell`.

- [ ] **Step 3: Create router factory with hash history**

Create `src/app/routing/router.tsx`:

```tsx
import { RouterProvider, createHashHistory, createRouter } from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';
import type { JSX } from 'react';
import { routeTree } from './routes';

export function createAppRouter(history: RouterHistory = createHashHistory()) {
  return createRouter({
    routeTree,
    history,
    defaultPreload: 'intent',
  });
}

export const appRouter = createAppRouter();

export type AppRouter = typeof appRouter;

export type AppRouterProviderProps = {
  readonly router?: AppRouter;
};

export function AppRouterProvider({ router = appRouter }: AppRouterProviderProps): JSX.Element {
  return <RouterProvider router={router} />;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof appRouter;
  }
}
```

Expected: production uses hash URLs; tests can pass `createMemoryHistory({ initialEntries: [...] })` into `createAppRouter`.

- [ ] **Step 4: Replace Stage 0 App with router provider**

Replace `src/app/App.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect } from 'react';
import { AppRouterProvider } from './routing/router';
import type { AppRouter } from './routing/router';
import { applyTheme } from '@shared/theme/theme';

export type AppProps = {
  readonly router?: AppRouter;
};

export function App({ router }: AppProps): JSX.Element {
  useEffect(() => {
    applyTheme();
  }, []);

  return <AppRouterProvider router={router} />;
}
```

Expected: app bootstraps theme and routing only.

- [ ] **Step 5: Remove Stage 0 smoke CSS**

Run:

```powershell
Remove-Item -LiteralPath src\app\App.module.css
```

Expected: Stage 0 panel styles are gone and no import references remain.

- [ ] **Step 6: Create setup and health screens**

Create `src/features/setup/SetupScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, StatusChip } from '@shared/ui';
import styles from './SetupScreen.module.css';

export function SetupScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.screen} aria-labelledby="setup-title">
      <StatusChip tone="info">Stage 1</StatusChip>
      <h1 id="setup-title">{t('routes.setup.title')}</h1>
      <p>{t('routes.setup.description')}</p>
      <Button variant="primary">{t('routes.setup.primaryAction')}</Button>
    </section>
  );
}
```

Create `src/features/setup/SetupScreen.module.css`:

```css
.screen {
  display: grid;
  align-content: center;
  justify-items: start;
  min-height: 100%;
  width: min(640px, calc(100vw - 48px));
  margin: 0 auto;
  gap: 18px;
}

.screen h1 {
  margin: 0;
  font-size: 32px;
  font-weight: 650;
  letter-spacing: 0;
}

.screen p {
  max-width: 560px;
  margin: 0;
  color: var(--color-text-muted);
  line-height: 1.65;
}
```

Create `src/features/health/HealthScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusChip } from '@shared/ui';
import styles from './HealthScreen.module.css';

const healthRows = ['SQLite', 'Провайдеры', 'Модели', 'Embeddings', 'Фоновые задачи'] as const;

export function HealthScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.screen} aria-labelledby="health-title">
      <div>
        <h1 id="health-title">{t('routes.health.title')}</h1>
        <p>{t('routes.health.description')}</p>
      </div>
      <div className={styles.rows}>
        {healthRows.map((row) => (
          <div className={styles.row} key={row}>
            <span>{row}</span>
            <StatusChip tone="success">{t('titleBar.healthy')}</StatusChip>
          </div>
        ))}
      </div>
    </section>
  );
}
```

Create `src/features/health/HealthScreen.module.css`:

```css
.screen {
  display: grid;
  align-content: center;
  width: min(760px, calc(100vw - 48px));
  min-height: 100%;
  margin: 0 auto;
  gap: 28px;
}

.screen h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 650;
  letter-spacing: 0;
}

.screen p {
  margin: 10px 0 0;
  color: var(--color-text-muted);
}

.rows {
  display: grid;
  border-top: 1px solid var(--color-border);
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 24px;
  border-bottom: 1px solid var(--color-border);
  padding: 16px 0;
}
```

Expected: setup and health routes are visually quiet and do not introduce panels or sidebars.

- [ ] **Step 7: Create projects screens**

Create `ProjectsScreen`, `NewProjectScreen`, `ProjectScreen` and `ProjectSessionScreen` with:

```tsx
// src/features/projects/ProjectsScreen.tsx
import { Filter, MoreHorizontal, Search } from 'lucide-react';
import type { JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { Badge, IconButton, SegmentedControl, StatusDot, TextInput } from '@shared/ui';
import styles from './ProjectsScreen.module.css';

const projectRows = [
  {
    id: 'personal-assistant',
    name: 'Личный ассистент',
    type: 'Chat',
    tags: ['работа', 'продуктивность'],
    language: 'RU',
    lastOpened: 'Сегодня, 10:22',
    status: 'ok',
  },
  {
    id: 'elaria',
    name: 'Хроники Эларии',
    type: 'Story',
    tags: ['фэнтези', 'мир'],
    language: 'RU',
    lastOpened: 'Вчера, 21:04',
    nsfw: true,
    status: 'ok',
  },
  {
    id: 'training-chat',
    name: 'Тренировочный чат',
    type: 'Chat',
    tags: ['тест', 'черновики'],
    language: 'RU',
    lastOpened: 'Не открывался',
    status: 'warning',
  },
] as const;

export function ProjectsScreen(): JSX.Element {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('all');

  return (
    <section className={styles.screen} aria-labelledby="projects-title">
      <header className={styles.header}>
        <h1 id="projects-title">{t('routes.projects.title')}</h1>
        <Link className={styles.newProjectLink} to="/projects/new">
          {t('common.newProject')}
        </Link>
      </header>
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <Search size={18} aria-hidden="true" />
          <TextInput
            aria-label={t('common.search')}
            placeholder={t('routes.projects.searchPlaceholder')}
          />
        </label>
        <SegmentedControl
          ariaLabel={t('routes.projects.title')}
          selectedId={filter}
          onSelect={setFilter}
          segments={[
            { id: 'all', label: t('routes.projects.all') },
            { id: 'chat', label: t('routes.projects.chat') },
            { id: 'story', label: t('routes.projects.story') },
            { id: 'roleplay', label: t('routes.projects.roleplay') },
          ]}
        />
        <IconButton label={t('routes.projects.filter')}>
          <Filter size={18} aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.list}>
        {projectRows.map((project) => (
          <Link
            className={styles.projectRow}
            key={project.id}
            to="/projects/$projectId"
            params={{ projectId: project.id }}
          >
            <strong>{project.name}</strong>
            <span className={styles.meta}>
              <Badge tone={project.type === 'Chat' ? 'info' : 'neutral'}>{project.type}</Badge>
              {project.tags.map((tag) => (
                <Badge key={tag}>{tag}</Badge>
              ))}
            </span>
            <span>{project.language}</span>
            <span>{project.nsfw ? <Badge>NSFW</Badge> : null}</span>
            <span className={styles.muted}>{project.lastOpened}</span>
            <span className={styles.status}>
              <StatusDot
                label={
                  project.status === 'ok' ? t('titleBar.healthy') : t('routes.projects.emptyStatus')
                }
                tone={project.status === 'ok' ? 'success' : 'warning'}
              />
              <MoreHorizontal size={18} aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
```

Create `src/features/projects/NewProjectScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ModalSurface } from '@shared/ui';
import styles from './NewProjectScreen.module.css';

export function NewProjectScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.screen}>
      <ModalSurface labelledBy="new-project-title">
        <h1 id="new-project-title">{t('routes.newProject.title')}</h1>
        <p>{t('routes.newProject.description')}</p>
        <div className={styles.actions}>
          <Button>{t('common.cancel')}</Button>
          <Button variant="primary">{t('common.done')}</Button>
        </div>
      </ModalSurface>
    </div>
  );
}
```

Create `src/features/projects/ProjectScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import { Paperclip, Send, Sparkles } from 'lucide-react';
import styles from './ProjectWorkspace.module.css';

export type ProjectScreenProps = {
  readonly projectId: string;
};

export function ProjectScreen({ projectId }: ProjectScreenProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.workspace} aria-labelledby="project-title">
      <div className={styles.center}>
        <StatusChip tone="info">{projectId}</StatusChip>
        <h1 id="project-title">{t('routes.project.title')}</h1>
        <p>{t('routes.project.description')}</p>
      </div>
      <ComposerBase
        placeholder={t('composer.placeholder')}
        leadingActions={
          <>
            <IconButton label={t('composer.attach')}>
              <Paperclip size={18} aria-hidden="true" />
            </IconButton>
            <IconButton label={t('composer.suggestions')}>
              <Sparkles size={18} aria-hidden="true" />
            </IconButton>
          </>
        }
        trailingActions={
          <IconButton label={t('composer.send')}>
            <Send size={18} aria-hidden="true" />
          </IconButton>
        }
      />
    </section>
  );
}
```

Create `src/features/projects/ProjectSessionScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusChip } from '@shared/ui';
import styles from './ProjectWorkspace.module.css';

export type ProjectSessionScreenProps = {
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.workspace} aria-labelledby="session-title">
      <div className={styles.center}>
        <StatusChip tone="info">{projectId}</StatusChip>
        <StatusChip>{sessionId}</StatusChip>
        <h1 id="session-title">{t('routes.session.title')}</h1>
        <p>{t('routes.session.description')}</p>
      </div>
    </section>
  );
}
```

Expected: projects routes resemble the reference: centered list, one primary new-project action, compact filters and no sidebar.

- [ ] **Step 8: Create settings route**

Create `src/features/settings/SettingsScreen.tsx`:

```tsx
import { Brain, Cpu, Globe2, Monitor, Palette, Settings2 } from 'lucide-react';
import type { JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ModalSurface, SegmentedControl, StatusChip } from '@shared/ui';
import styles from './SettingsScreen.module.css';

const settingsTabs = [
  { id: 'general', icon: Settings2, translationKey: 'routes.settings.tabs.general' },
  { id: 'providers', icon: Cpu, translationKey: 'routes.settings.tabs.providers' },
  { id: 'models', icon: Monitor, translationKey: 'routes.settings.tabs.models' },
  { id: 'memory', icon: Brain, translationKey: 'routes.settings.tabs.memory' },
  { id: 'interface', icon: Palette, translationKey: 'routes.settings.tabs.interface' },
  { id: 'expert', icon: Settings2, translationKey: 'routes.settings.tabs.expert' },
] as const;

export function SettingsScreen(): JSX.Element {
  const { t } = useTranslation();
  const [mode, setMode] = useState('basic');

  return (
    <div className={styles.screen}>
      <ModalSurface className={styles.surface} labelledBy="settings-title">
        <header className={styles.header}>
          <h1 id="settings-title">{t('routes.settings.title')}</h1>
        </header>
        <nav className={styles.tabs} aria-label={t('routes.settings.title')}>
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button className={styles.tab} key={tab.id} type="button">
                <Icon size={18} aria-hidden="true" />
                {t(tab.translationKey)}
              </button>
            );
          })}
        </nav>
        <div className={styles.formRows}>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.language')}</strong>
              <span>{t('routes.settings.languageValue')}</span>
            </div>
            <Globe2 size={18} aria-hidden="true" />
          </div>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.theme')}</strong>
              <span>{t('routes.settings.themeValue')}</span>
            </div>
            <Palette size={18} aria-hidden="true" />
          </div>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.mode')}</strong>
            </div>
            <SegmentedControl
              ariaLabel={t('routes.settings.mode')}
              selectedId={mode}
              onSelect={setMode}
              segments={[
                { id: 'basic', label: t('common.basic') },
                { id: 'advanced', label: t('common.advanced') },
                { id: 'expert', label: t('common.expert') },
              ]}
            />
          </div>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.localData')}</strong>
              <span>{t('routes.settings.localDataDescription')}</span>
            </div>
            <StatusChip tone="success">{t('routes.settings.active')}</StatusChip>
          </div>
        </div>
        <footer className={styles.footer}>
          <Button>{t('common.cancel')}</Button>
          <Button variant="primary">{t('common.done')}</Button>
        </footer>
      </ModalSurface>
    </div>
  );
}
```

Expected: settings route is a centered modal/surface with tabs/segments and Basic/Advanced/Expert mode, not a full dashboard.

- [ ] **Step 9: Add CSS modules for project and settings screens**

Create CSS modules with these required properties:

```css
/* ProjectsScreen.module.css */
.screen {
  width: min(var(--content-max-width), calc(100vw - 72px));
  margin: 0 auto;
  padding: 132px 0 48px;
}

.header,
.toolbar,
.projectRow,
.status,
.meta {
  display: flex;
  align-items: center;
}

.header {
  justify-content: space-between;
  margin-bottom: 32px;
}

.header h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0;
}

.toolbar {
  gap: 16px;
  margin-bottom: 28px;
}

.searchBox {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 10px;
  min-width: 280px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 0 12px;
  background: rgba(16, 20, 28, 0.52);
  color: var(--color-text-muted);
}

.searchBox input {
  border: 0;
  padding-inline: 0;
  background: transparent;
}

.list {
  border-top: 1px solid var(--color-border);
}

.projectRow {
  display: grid;
  grid-template-columns: minmax(180px, 1.6fr) minmax(240px, 2fr) 64px 80px 150px 80px;
  gap: 18px;
  min-height: 72px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text);
  text-decoration: none;
}

.projectRow:hover {
  background: rgba(255, 255, 255, 0.025);
}

.meta {
  flex-wrap: wrap;
  gap: 8px;
}

.muted {
  color: var(--color-text-muted);
}

.status {
  justify-content: flex-end;
  gap: 16px;
  color: var(--color-text-muted);
}

.newProjectLink {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  border: 1px solid var(--color-accent);
  border-radius: var(--radius-sm);
  padding: 0 16px;
  color: var(--color-on-accent);
  background: linear-gradient(180deg, var(--color-accent-strong), var(--color-accent));
  font-weight: 560;
  text-decoration: none;
}
```

```css
/* ProjectWorkspace.module.css */
.workspace {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  justify-items: center;
  min-height: 100%;
  padding: 72px 24px 32px;
}

.center {
  display: grid;
  align-content: center;
  justify-items: center;
  max-width: 640px;
  gap: 14px;
  text-align: center;
}

.center h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 600;
  letter-spacing: 0;
}

.center p {
  margin: 0;
  color: var(--color-text-muted);
  line-height: 1.65;
}
```

```css
/* NewProjectScreen.module.css */
.screen {
  display: grid;
  min-height: 100%;
  place-items: center;
  padding: 32px;
}

.screen h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 600;
  letter-spacing: 0;
}

.screen p {
  color: var(--color-text-muted);
  line-height: 1.65;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 28px;
}
```

```css
/* SettingsScreen.module.css */
.screen {
  display: grid;
  min-height: 100%;
  place-items: center;
  padding: 32px;
  background: rgba(0, 0, 0, 0.18);
}

.surface {
  display: grid;
  gap: 22px;
}

.header h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  letter-spacing: 0;
}

.tabs {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  border-bottom: 1px solid var(--color-border);
}

.tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
}

.tab:first-child {
  border-bottom-color: var(--color-accent);
  color: var(--color-text);
}

.formRows {
  display: grid;
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 24px;
  border-bottom: 1px solid var(--color-border);
  padding: 16px 0;
}

.row strong,
.row span {
  display: block;
}

.row span {
  margin-top: 4px;
  color: var(--color-text-muted);
}

.footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}
```

Expected: static screens align with UI references and keep text within containers on desktop minimum width.

- [ ] **Step 10: Run typecheck and fix exact TypeScript issues**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [ ] **Step 11: Commit router and screens**

Run:

```powershell
git add src/app/App.tsx src/app/routing src/features src/app/App.module.css
git commit -m "feat: add stage 1 routes and static screens"
```

Expected: commit succeeds. If `src/app/App.module.css` was deleted, the delete is included in this commit.

## Task 8: Component And Routing Tests

**Files:**

- Create: `tests/app/routing.test.tsx`
- Create: `tests/app/shell.test.tsx`
- Create: `tests/shared/ui-primitives.test.tsx`
- Modify: `tests/setup/vitest.setup.ts`

- [ ] **Step 1: Mock the Electron bridge in Vitest setup**

Replace `tests/setup/vitest.setup.ts` with:

```ts
import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';
import type { ElectronBridge } from '@shared/lib/electron-api';

const bridge: ElectronBridge = {
  ping: vi.fn().mockResolvedValue('pong'),
  getAppInfo: vi.fn().mockResolvedValue({
    name: 'Infinity Chat',
    version: '0.1.0',
    platform: 'win32',
  }),
  windowControls: {
    minimize: vi.fn().mockResolvedValue(undefined),
    toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: true }),
    close: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockResolvedValue({ isMaximized: false }),
  },
};

Object.defineProperty(window, 'infinity', {
  configurable: true,
  value: bridge,
});
```

Expected: shell tests can render title bar without a real Electron runtime.

- [ ] **Step 2: Add routing tests**

Create `tests/app/routing.test.tsx`:

```tsx
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';

function renderRoute(path: string): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<RouterProvider router={router} />);
}

describe('stage 1 routing', () => {
  it.each([
    ['/setup', 'Первичная настройка'],
    ['/health', 'Состояние приложения'],
    ['/projects', 'Проекты'],
    ['/projects/new', 'Новый проект'],
    ['/projects/personal-assistant', 'Проект'],
    ['/projects/personal-assistant/sessions/default', 'Сессия'],
    ['/settings', 'Настройки'],
  ])('renders %s', async (path, heading) => {
    renderRoute(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByText('Infinity Chat')).toBeInTheDocument();
  });
});
```

Expected: every Stage 1 route renders through the shell and uses Russian text.

- [ ] **Step 3: Add shell tests**

Create `tests/app/shell.test.tsx`:

```tsx
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';

function renderShell(): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects'] }));
  render(<RouterProvider router={router} />);
}

describe('TitleBar', () => {
  it('shows shell affordances', async () => {
    renderShell();

    expect(await screen.findByText('Infinity Chat')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+K')).toBeInTheDocument();
    expect(screen.getByLabelText('Открыть настройки')).toBeInTheDocument();
    expect(screen.getByLabelText('Свернуть')).toBeInTheDocument();
    expect(screen.getByLabelText('Развернуть')).toBeInTheDocument();
    expect(screen.getByLabelText('Закрыть')).toBeInTheDocument();
  });

  it('calls safe window control methods', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(await screen.findByLabelText('Свернуть'));

    expect(window.infinity.windowControls.minimize).toHaveBeenCalledTimes(1);
    expect(vi.isMockFunction(window.infinity.windowControls.minimize)).toBe(true);
  });
});
```

Expected: title bar is testable without Electron internals.

- [ ] **Step 4: Install user-event for interaction tests**

Run:

```powershell
npm install -D @testing-library/user-event
```

Expected: `package.json` and `package-lock.json` update with an exact dev dependency.

- [ ] **Step 5: Add Shared UI primitive tests**

Create `tests/shared/ui-primitives.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button, ComposerBase, SegmentedControl, StatusChip, TextInput } from '@shared/ui';

describe('Shared UI primitives', () => {
  it('renders form primitives with accessible names', () => {
    render(
      <>
        <Button>Сохранить</Button>
        <TextInput aria-label="Название" />
        <ComposerBase aria-label="Сообщение" placeholder="Напишите сообщение..." />
        <StatusChip tone="success">Активно</StatusChip>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Название' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Сообщение' })).toBeInTheDocument();
    expect(screen.getByText('Активно')).toBeInTheDocument();
  });

  it('reports selected segment changes', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();

    render(
      <SegmentedControl
        ariaLabel="Фильтр"
        selectedId="all"
        onSelect={onSelect}
        segments={[
          { id: 'all', label: 'Все' },
          { id: 'chat', label: 'Chat' },
        ]}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Chat' }));

    expect(onSelect).toHaveBeenCalledWith('chat');
  });
});
```

Expected: primitives are accessible and interaction wiring is covered.

- [ ] **Step 6: Run tests**

Run:

```powershell
npm run test
```

Expected: Stage 0 smoke test and new Stage 1 tests pass.

- [ ] **Step 7: Commit tests**

Run:

```powershell
git add package.json package-lock.json tests
git commit -m "test: cover stage 1 shell and routing"
```

Expected: commit succeeds.

## Task 9: Verification And Manual UX Check

**Files:**

- Verify: all Stage 1 source, tests and docs.
- Modify: `00plans/v1-rough-implementation-plan.md` only if the detailed Stage 1 plan link is missing.

- [ ] **Step 1: Format all supported files**

Run:

```powershell
npm run format
```

Expected: Prettier formats TypeScript, CSS and Markdown files without changing ignored binary UI references.

- [ ] **Step 2: Run TypeScript typecheck**

Run:

```powershell
npm run typecheck
```

Expected: command exits with code `0`.

- [ ] **Step 3: Run ESLint**

Run:

```powershell
npm run lint
```

Expected: command exits with code `0` and zero warnings.

- [ ] **Step 4: Run Vitest**

Run:

```powershell
npm run test
```

Expected: all tests pass.

- [ ] **Step 5: Run production build**

Run:

```powershell
npm run build
```

Expected: electron-vite builds main, preload and renderer into `out`.

- [ ] **Step 6: Run static color scan for direct component colors**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared\ui -Recurse -File -Include *.css
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match '#[0-9a-fA-F]{3,8}') {
    $file.FullName
  }
}
```

Expected: no output except `src\shared\theme\tokens.css`. If another CSS module needs a one-off transparent white/black value, replace it with a semantic token or document why the direct value is local alpha overlay.

- [ ] **Step 7: Run renderer Node/Electron import scan**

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

Expected: no renderer/shared renderer code imports Electron, Node.js, filesystem APIs or `ipcRenderer`.

- [ ] **Step 8: Run the app in dev mode**

Run:

```powershell
npm run dev
```

Expected manual checks:

- Electron opens a frameless Windows-style window.
- Top bar shows `Infinity Chat`, project affordance, green status dot, `Ctrl+K`, settings icon and minimize/maximize/close buttons.
- `/setup`, `/health`, `/projects`, `/projects/new`, `/projects/personal-assistant`, `/projects/personal-assistant/sessions/default`, and `/settings` open by entering hash URLs in the devtools location or by test navigation.
- `/projects` has no permanent sidebar and no dashboard metrics.
- `/settings` appears as a centered surface, not a full admin page.
- Window minimize, maximize/restore and close controls work.

- [ ] **Step 9: Run build preview smoke**

Run:

```powershell
npm run build
npm run preview
```

Expected: packaged preview loads `file://` renderer with hash routing intact. Opening `#/settings` and `#/projects/personal-assistant/sessions/default` works without a dev server rewrite.

- [ ] **Step 10: Commit final verification fixes**

Run after any formatting or verification fixes:

```powershell
git status --short
git add src tests package.json package-lock.json 00plans
git commit -m "chore: verify stage 1 shell"
```

Expected: final Stage 1 branch has only intended changes and all verification commands pass.

## Acceptance Checklist

- [ ] All required routes render:
  - `/setup`;
  - `/health`;
  - `/projects`;
  - `/projects/new`;
  - `/projects/:projectId`;
  - `/projects/:projectId/sessions/:sessionId`;
  - `/settings`.
- [ ] Router uses TanStack Router and hash history for Electron `file://` compatibility.
- [ ] App root has one Windows-style top bar and one empty-canvas content area.
- [ ] UI has no permanent sidebar.
- [ ] UI has no dashboard grid or decorative hero page.
- [ ] Title bar shows app/project title, health/status dot, `Ctrl+K`, settings/menu icon and minimize/maximize/close controls.
- [ ] Window controls use preload IPC and do not expose `ipcRenderer`.
- [ ] `BrowserWindow` keeps `contextIsolation: true` and `nodeIntegration: false`.
- [ ] Renderer code does not import `electron`, `node:*`, `fs`, `path`, `ipcRenderer` or use `require`.
- [ ] Infinity Dark theme is applied through semantic CSS custom properties.
- [ ] Shared UI primitives exist for button, icon button, input, textarea/composer base, modal surface, tabs/segments, badge, status dot and status chip.
- [ ] Stage 1 user-facing shell text goes through i18n resources.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.
- [ ] Manual `npm run dev` check confirms the shell visually matches `00docs/design-v1.md` and `00docs/ui-ref/chat.png` / `projects.png` / `settings.png`.

## Risks And Mitigations

- Risk: Browser history breaks in packaged Electron because `file://` has no rewrite server.
  Mitigation: use TanStack Router `createHashHistory()` by default and memory history only in tests.

- Risk: custom title bar accidentally exposes broad Electron or OS access.
  Mitigation: preload exposes only `minimize`, `toggleMaximize`, `close` and `getState`; renderer never sees `ipcRenderer`.

- Risk: the shell grows a hidden navigation sidebar.
  Mitigation: root layout is only title bar plus canvas; projects, settings and future command palette live as route screens or overlays.

- Risk: Shared UI primitives become a visual system rewrite.
  Mitigation: Stage 1 primitives are thin, token-based and focused on required controls only.

- Risk: direct colors spread through CSS Modules.
  Mitigation: run the color scan in Task 9 and move repeated colors into `src/shared/theme/tokens.css`.

- Risk: static route screens are mistaken for finished features.
  Mitigation: copy says Stage 1 only wires shell and route surfaces; persistence and workflows are assigned to later stages.

## Self-Review

- Spec coverage: this plan covers title bar, health/status dot, `Ctrl+K` affordance, settings icon, window controls, all rough-plan routes, CSS Modules, theme tokens, Infinity Dark, Shared UI primitives and Russian i18n.
- Architecture consistency: renderer remains separated from Electron internals; only `src/main`, `src/preload` and `src/shared/lib/electron-api.ts` touch the IPC boundary.
- UI consistency: screens follow empty-canvas rules, avoid sidebars, avoid dashboard metrics and keep settings in a centered surface.
- Placeholder scan: the plan uses concrete files, commands, snippets and expected outcomes. No task is left as an unspecified future implementation.
- Type consistency: `ElectronBridge`, `WindowControlsBridge`, `WindowState`, `AppRouter`, route params and i18n keys are named consistently across tasks.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-1-ui-shell-theme-routing-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
