# Stage 12 Playwright Smoke E2E And UX Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** add stable Playwright smoke/e2e coverage for the main v1 desktop flows and finish the UX states that those flows depend on.

**Architecture:** Playwright launches the production Electron output through `_electron.launch()` after `electron-vite build`. Each e2e test gets an isolated Electron `userData` directory and an isolated Postgres schema through `INFINITY_POSTGRES_SEARCH_PATH`, while still using the existing localhost Docker services for Postgres, Qdrant and file-vault. E2E-only hooks are main-process guarded by `INFINITY_E2E=1` and are limited to test isolation plus deterministic native file selection.

**Tech Stack:** Electron, electron-vite, React, TypeScript, CSS Modules, CSS custom properties, TanStack Router, TanStack Query, Zustand, Postgres, Qdrant, file-vault, Vitest, React Testing Library, Playwright Test, Playwright Electron automation.

---

## Sources And Current State

Read before implementation:

- `00docs/development-rules-v1.md` - renderer security, Zustand ownership, stage verification commands.
- `00docs/design-v1.md` - empty canvas, modal/overlay rules, quiet background task states.
- `00docs/technical-spec-v1.md` - Playwright is experimental for Electron smoke/e2e.
- `00docs/docker-backend-stack-v1.md` - local Docker service ports and workflow.
- `00plans/v1-rough-implementation-plan.md` - Stage 12 scope and acceptance criteria.
- `src/main/index.ts` - Electron launch, renderer loading, native file picker adapter.
- `src/main/db/postgres.ts` - Postgres pool creation used by the real app.
- `src/app/routing/routes.tsx` - current routes covered by smoke tests.
- `src/features/setup/SetupScreen.tsx` - first-launch wizard labels and flow.
- `src/features/projects/NewProjectScreen.tsx` - create Chat project wizard labels and flow.
- `src/features/chat/ChatScreen.tsx` and `src/features/chat/ChatComposer.tsx` - chat, files and search entry points.
- `src/features/settings/settings-panels.tsx` - current theme row and settings mode behavior.

Context7 documentation checked:

- `/microsoft/playwright` for Playwright Test config, fixtures, web-first assertions, traces, screenshots and videos.
- `/microsoft/playwright.dev` for Electron automation with `_electron.launch()`, `electronApplication.firstWindow()` and main-process evaluation.

Current code already provides:

- Electron main/preload/renderer split with context isolation and typed bridge.
- Docker-backed Postgres/Qdrant/file-vault baseline.
- Setup, health, projects, create-project, chat runtime, files, search, settings, command palette, memory and jobs UI.
- Mock provider adapter in main process, but no normal UI for creating a mock provider. E2E will seed mock provider rows directly in its isolated Postgres schema.
- Unit/component tests under `tests/app`, `tests/main`, `tests/preload`, `tests/shared` and one early `tests/smoke/stage0.test.ts`.

Important constraints:

- Do not bypass the preload bridge from renderer tests.
- Do not connect renderer code to Postgres, Qdrant, file-vault, Docker or Node APIs.
- Do not add Redis, SQLite, MinIO, pgvector, LanceDB or a new persistence layer.
- Do not expose API keys, file-vault tokens, connection strings, storage keys, local paths or Qdrant IDs in UI, DTO assertions, screenshots or Playwright logs.
- Do not make Playwright depend on a real external AI provider.
- Do not make e2e mutate the developer's default Postgres schema.
- Do not start Docker automatically from Playwright; the script must fail with a clear message when `npm run docker:dev:up` was not run.

## File Structure

Create:

- `playwright.config.ts` - Playwright Test config for Electron smoke tests.
- `tsconfig.e2e.json` - TypeScript config for Playwright config and e2e support files.
- `src/main/e2e-runtime.ts` - guarded e2e-only helpers for userData override and native file selection.
- `tests/main/e2e-runtime.test.ts` - unit tests for e2e-only main helpers.
- `tests/main/db/postgres-pool-config.test.ts` - unit tests for Postgres search-path config.
- `tests/e2e/support/postgres.ts` - isolated schema creation, cleanup and mock provider seeding.
- `tests/e2e/support/services.ts` - local Docker service preflight checks.
- `tests/e2e/support/electron-test.ts` - Playwright fixtures for Electron app, page, temp userData and fixture files.
- `tests/e2e/first-launch-chat-smoke.spec.ts` - first launch, setup, health, project, chat, files, search, settings and theme smoke.
- `tests/e2e/ux-polish.spec.ts` - window sizing and modal bounds smoke.
- `src/app/theme/AppThemeController.tsx` - loads persisted theme and applies theme tokens.
- `src/app/theme/index.ts` - theme controller export.
- `tests/app/theme.test.tsx` - theme controller and theme id tests.
- `00docs/e2e-playwright-v1.md` - e2e runbook and instability fallback decision.

Modify:

- `.gitignore` - ignore Playwright artifacts.
- `package.json` and `package-lock.json` - add Playwright dependency and scripts.
- `src/main/index.ts` - call guarded e2e helpers and use e2e file selection adapter.
- `src/main/db/postgres.ts` - allow a validated `INFINITY_POSTGRES_SEARCH_PATH`.
- `src/shared/theme/theme.ts` - add theme ids, labels and validation.
- `src/shared/theme/tokens.css` - add a second dark theme for the smokeable theme switch.
- `src/app/App.tsx` - render `AppThemeController` inside `InfinityQueryProvider`.
- `src/features/settings/settings-panels.tsx` - replace the non-switching theme button with a real theme select.
- `src/shared/i18n/resources.ts` - add Russian labels for theme select and Playwright-facing states.
- `tests/app/settings-surface.test.tsx` - cover theme mutation and no-secret rendering after the settings change.
- `tests/main/dev-renderer-url.test.ts` - cover e2e userData override and adjusted window size.
- `00plans/v1-rough-implementation-plan.md` - link this detailed Stage 12 plan.

Do not modify:

- `migrations/postgres/*`
- `docker-compose.dev.yml`
- `docker-compose.prod.yml`
- `src/preload/index.ts`
- `src/shared/ipc/contracts.ts`

## Task 1: Add Playwright Test Baseline

**Files:**

- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `.gitignore`
- Create: `playwright.config.ts`
- Create: `tsconfig.e2e.json`

- [ ] **Step 1: Install Playwright Test**

Run:

```powershell
npm install --save-dev @playwright/test@1.58.2
```

Expected: `package.json` and `package-lock.json` include the exact Playwright Test version because `.npmrc` has `save-exact=true`.

- [ ] **Step 2: Add scripts**

Modify `package.json` scripts:

```json
{
  "test:e2e": "playwright test -c playwright.config.ts",
  "test:e2e:build": "npm run build && npm run test:e2e",
  "typecheck": "tsc --noEmit -p tsconfig.node.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.e2e.json"
}
```

- [ ] **Step 3: Create Playwright config**

Create `playwright.config.ts`:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  outputDir: 'test-results/playwright',
  use: {
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    video: 'retain-on-failure',
  },
});
```

- [ ] **Step 4: Add e2e TypeScript config**

Create `tsconfig.e2e.json`:

```json
{
  "compilerOptions": {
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
    "types": ["node", "@playwright/test"],
    "baseUrl": ".",
    "paths": {
      "@main/*": ["src/main/*"],
      "@shared/*": ["src/shared/*"]
    }
  },
  "include": ["playwright.config.ts", "tests/e2e/**/*.ts"]
}
```

- [ ] **Step 5: Ignore Playwright artifacts**

Append to `.gitignore`:

```gitignore
playwright-report/
test-results/
.e2e/
```

- [ ] **Step 6: Run focused checks**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

Run:

```powershell
npm run test:e2e -- --list
```

Expected: PASS with `0 tests` until e2e specs are added.

- [ ] **Step 7: Commit**

```powershell
git add package.json package-lock.json .gitignore playwright.config.ts tsconfig.e2e.json
git commit -m "test: add playwright electron baseline"
```

## Task 2: Add Guarded E2E Runtime Hooks

**Files:**

- Create: `src/main/e2e-runtime.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/db/postgres.ts`
- Create: `tests/main/e2e-runtime.test.ts`
- Create: `tests/main/db/postgres-pool-config.test.ts`
- Modify: `tests/main/dev-renderer-url.test.ts`

- [ ] **Step 1: Write failing Postgres config tests**

Create `tests/main/db/postgres-pool-config.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { buildPostgresPoolConfig } from '@main/db/postgres';
import type { LocalServicesConfig } from '@main/config/local-services';

const baseConfig: LocalServicesConfig['postgres'] = {
  database: 'infinity_chat',
  host: '127.0.0.1',
  password: 'infinity_dev',
  port: 17001,
  user: 'infinity',
};

describe('Postgres pool config', () => {
  it('adds a validated search path for e2e isolation', () => {
    expect(
      buildPostgresPoolConfig(baseConfig, {
        INFINITY_POSTGRES_SEARCH_PATH: 'infinity_e2e_abc123',
      }),
    ).toMatchObject({
      options: '-c search_path=infinity_e2e_abc123',
    });
  });

  it('rejects unsafe search path values', () => {
    expect(() =>
      buildPostgresPoolConfig(baseConfig, {
        INFINITY_POSTGRES_SEARCH_PATH: 'public;drop schema public',
      }),
    ).toThrow('Unsafe Postgres search path');
  });
});
```

- [ ] **Step 2: Write failing e2e runtime tests**

Create `tests/main/e2e-runtime.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  configureE2eUserDataPath,
  getE2eOpenDialogSelection,
} from '@main/e2e-runtime';

describe('e2e runtime helpers', () => {
  it('sets Electron userData only in e2e mode', () => {
    const app = { setPath: vi.fn() };

    configureE2eUserDataPath(app, {
      INFINITY_E2E: '1',
      INFINITY_USER_DATA_PATH: 'F:\\tmp\\infinity-e2e-user-data',
    });

    expect(app.setPath).toHaveBeenCalledWith('userData', 'F:\\tmp\\infinity-e2e-user-data');
  });

  it('ignores userData overrides outside e2e mode', () => {
    const app = { setPath: vi.fn() };

    configureE2eUserDataPath(app, {
      INFINITY_USER_DATA_PATH: 'F:\\tmp\\ignored',
    });

    expect(app.setPath).not.toHaveBeenCalled();
  });

  it('parses deterministic e2e file selection', () => {
    expect(
      getE2eOpenDialogSelection({
        INFINITY_E2E: '1',
        INFINITY_E2E_FILE_PICKER_PATHS: JSON.stringify(['F:\\tmp\\smoke-notes.md']),
      }),
    ).toEqual({
      canceled: false,
      filePaths: ['F:\\tmp\\smoke-notes.md'],
    });
  });

  it('returns null for normal native file dialogs', () => {
    expect(getE2eOpenDialogSelection({})).toBeNull();
  });
});
```

- [ ] **Step 3: Run failing tests**

Run:

```powershell
npm run test -- tests/main/db/postgres-pool-config.test.ts tests/main/e2e-runtime.test.ts
```

Expected: FAIL because `buildPostgresPoolConfig` and `src/main/e2e-runtime.ts` do not exist yet.

- [ ] **Step 4: Implement Postgres search-path config**

Modify `src/main/db/postgres.ts`:

```ts
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { LocalServicesConfig } from '@main/config/local-services';
import type { InfinityDatabase } from './schema';

const { Pool } = pg;

type PostgresPoolEnv = {
  readonly INFINITY_POSTGRES_SEARCH_PATH?: string;
};

function validateSearchPath(searchPath: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(searchPath)) {
    throw new Error(`Unsafe Postgres search path: ${searchPath}`);
  }

  return searchPath;
}

export function buildPostgresPoolConfig(
  config: LocalServicesConfig['postgres'],
  env: PostgresPoolEnv = process.env,
): pg.PoolConfig {
  const searchPath = env.INFINITY_POSTGRES_SEARCH_PATH;

  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 2_000,
    ...(searchPath ? { options: `-c search_path=${validateSearchPath(searchPath)}` } : {}),
  };
}

export function createPostgresPool(config: LocalServicesConfig['postgres']): pg.Pool {
  return new Pool(buildPostgresPoolConfig(config));
}

export function createPostgresKysely(pool: pg.Pool): Kysely<InfinityDatabase> {
  return new Kysely<InfinityDatabase>({
    dialect: new PostgresDialect({ pool }),
  });
}
```

- [ ] **Step 5: Implement e2e runtime helpers**

Create `src/main/e2e-runtime.ts`:

```ts
type E2eRuntimeEnv = {
  readonly INFINITY_E2E?: string;
  readonly INFINITY_E2E_FILE_PICKER_PATHS?: string;
  readonly INFINITY_USER_DATA_PATH?: string;
};

type UserDataPathApp = {
  readonly setPath: (name: 'userData', path: string) => void;
};

export type E2eOpenDialogSelection = {
  readonly canceled: boolean;
  readonly filePaths: readonly string[];
};

export function configureE2eUserDataPath(
  app: UserDataPathApp,
  env: E2eRuntimeEnv = process.env,
): void {
  if (env.INFINITY_E2E !== '1' || !env.INFINITY_USER_DATA_PATH) {
    return;
  }

  app.setPath('userData', env.INFINITY_USER_DATA_PATH);
}

export function getE2eOpenDialogSelection(
  env: E2eRuntimeEnv = process.env,
): E2eOpenDialogSelection | null {
  if (env.INFINITY_E2E !== '1' || env.INFINITY_E2E_FILE_PICKER_PATHS === undefined) {
    return null;
  }

  const parsed: unknown = JSON.parse(env.INFINITY_E2E_FILE_PICKER_PATHS);

  if (!Array.isArray(parsed) || !parsed.every((value) => typeof value === 'string')) {
    throw new Error('INFINITY_E2E_FILE_PICKER_PATHS must be a JSON array of file paths.');
  }

  return {
    canceled: parsed.length === 0,
    filePaths: parsed,
  };
}
```

- [ ] **Step 6: Wire helpers into Electron main**

Modify `src/main/index.ts`:

```ts
import { configureE2eUserDataPath, getE2eOpenDialogSelection } from '@main/e2e-runtime';
```

Call the userData override before `app.whenReady()`:

```ts
configureE2eUserDataPath(app);
```

Replace the `showOpenFileDialog` adapter body with:

```ts
showOpenFileDialog: (event) => {
  const e2eSelection = getE2eOpenDialogSelection();

  if (e2eSelection !== null) {
    return Promise.resolve(e2eSelection);
  }

  return dialog.showOpenDialog(windowFromEvent(event as Electron.IpcMainInvokeEvent), {
    title: 'Выберите файл',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Поддерживаемые файлы',
        extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'],
      },
      { name: 'Текст для RAG', extensions: ['txt', 'md'] },
      { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
    ],
  });
},
```

- [ ] **Step 7: Update main process tests**

Modify `tests/main/dev-renderer-url.test.ts`:

```ts
const app = {
  getPath: vi.fn(() => 'F:\\mock-user-data'),
  getName: vi.fn(() => 'Infinity Chat'),
  getVersion: vi.fn(() => '0.1.0'),
  setPath: vi.fn(),
  on: vi.fn((eventName: string, handler: (...args: unknown[]) => unknown) => {
    appHandlers.set(eventName, handler);
    return app;
  }),
  quit: vi.fn(),
  whenReady: vi.fn(() => Promise.resolve()),
};
```

Add test:

```ts
it('uses an e2e userData path override before backend initialization', async () => {
  process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';
  process.env.INFINITY_E2E = '1';
  process.env.INFINITY_USER_DATA_PATH = 'F:\\tmp\\infinity-e2e-user-data';

  await import('../../src/main/index');
  await waitForMainStartup();

  expect(electronMock.app.setPath).toHaveBeenCalledWith(
    'userData',
    'F:\\tmp\\infinity-e2e-user-data',
  );
});
```

Also restore `INFINITY_E2E` and `INFINITY_USER_DATA_PATH` in `afterEach`.

- [ ] **Step 8: Run focused tests**

Run:

```powershell
npm run test -- tests/main/db/postgres-pool-config.test.ts tests/main/e2e-runtime.test.ts tests/main/dev-renderer-url.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit**

```powershell
git add src/main/e2e-runtime.ts src/main/index.ts src/main/db/postgres.ts tests/main/e2e-runtime.test.ts tests/main/db/postgres-pool-config.test.ts tests/main/dev-renderer-url.test.ts
git commit -m "test: isolate electron e2e runtime"
```

## Task 3: Add Electron E2E Fixtures

**Files:**

- Create: `tests/e2e/support/postgres.ts`
- Create: `tests/e2e/support/services.ts`
- Create: `tests/e2e/support/electron-test.ts`

- [ ] **Step 1: Create isolated Postgres helpers**

Create `tests/e2e/support/postgres.ts`:

```ts
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;

type PostgresConfig = {
  readonly database: string;
  readonly host: string;
  readonly password: string;
  readonly port: number;
  readonly user: string;
};

export type SeededMockProvider = {
  readonly chatModelId: string;
  readonly providerId: string;
};

export type E2ePostgresSchema = {
  readonly pool: pg.Pool;
  readonly schemaName: string;
  readonly cleanup: () => Promise<void>;
  readonly seedMockProvider: () => Promise<SeededMockProvider>;
};

function getConfig(): PostgresConfig {
  return {
    database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
    password: process.env.INFINITY_POSTGRES_PASSWORD ?? 'infinity_dev',
    port: Number.parseInt(process.env.INFINITY_POSTGRES_PORT ?? '17001', 10),
    user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
  };
}

function createSchemaName(): string {
  return `infinity_e2e_${randomUUID().replaceAll('-', '_')}`;
}

function quoteIdentifier(identifier: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(identifier)) {
    throw new Error(`Unsafe Postgres identifier: ${identifier}`);
  }

  return `"${identifier}"`;
}

async function endPool(pool: pg.Pool): Promise<void> {
  await pool.end().catch((error: unknown) => {
    if (error instanceof Error && /end on pool more than once/i.test(error.message)) {
      return;
    }

    throw error;
  });
}

export async function createE2ePostgresSchema(): Promise<E2ePostgresSchema> {
  const config = getConfig();
  const schemaName = createSchemaName();
  const adminPool = new Pool(config);
  const quotedSchemaName = quoteIdentifier(schemaName);

  await adminPool.query(`CREATE SCHEMA ${quotedSchemaName}`);

  const pool = new Pool({
    ...config,
    options: `-c search_path=${schemaName}`,
  });

  return {
    pool,
    schemaName,
    cleanup: async () => {
      await endPool(pool);
      await adminPool.query(`DROP SCHEMA IF EXISTS ${quotedSchemaName} CASCADE`);
      await endPool(adminPool);
    },
    seedMockProvider: () => seedMockProvider(pool),
  };
}

async function seedMockProvider(pool: pg.Pool): Promise<SeededMockProvider> {
  const providerId = `e2e-mock-provider-${randomUUID()}`;
  const chatModelId = `e2e-mock-chat-${randomUUID()}`;
  const timestamp = new Date().toISOString();

  await pool.query(
    `
      INSERT INTO providers (id, name, kind, base_url, enabled, settings_json, created_at, updated_at)
      VALUES ($1, 'E2E Mock Provider', 'mock', NULL, true, '{}'::jsonb, $2, $2)
    `,
    [providerId, timestamp],
  );

  await pool.query(
    `
      INSERT INTO provider_models (
        id,
        provider_id,
        name,
        model_type,
        context_window,
        supports_streaming,
        supports_vision,
        supports_embeddings,
        created_at,
        updated_at
      )
      VALUES ($1, $2, 'mock-chat', 'chat', 8192, true, false, false, $3, $3)
    `,
    [chatModelId, providerId, timestamp],
  );

  return { chatModelId, providerId };
}
```

- [ ] **Step 2: Create Docker service preflight**

Create `tests/e2e/support/services.ts`:

```ts
import type { E2ePostgresSchema } from './postgres';

async function expectHttpOk(url: string, label: string): Promise<void> {
  try {
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`${label} returned HTTP ${response.status}.`);
    }
  } catch (error) {
    throw new Error(
      `${label} is unavailable at ${url}. Run npm run docker:dev:up before npm run test:e2e:build.`,
      { cause: error },
    );
  }
}

export async function assertLocalServicesReady(db: E2ePostgresSchema): Promise<void> {
  try {
    await db.pool.query('SELECT 1');
  } catch (error) {
    throw new Error(
      'Postgres is unavailable on the configured Infinity Chat dev port. Run npm run docker:dev:up before npm run test:e2e:build.',
      { cause: error },
    );
  }

  await expectHttpOk('http://127.0.0.1:17002/healthz', 'Qdrant');
  await expectHttpOk('http://127.0.0.1:17003/health', 'file-vault');
}
```

- [ ] **Step 3: Create Electron fixtures**

Create `tests/e2e/support/electron-test.ts`:

```ts
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { _electron as electron, type ElectronApplication } from 'playwright';
import { createE2ePostgresSchema, type E2ePostgresSchema } from './postgres';
import { assertLocalServicesReady } from './services';

type ElectronFixtures = {
  readonly electronApp: ElectronApplication;
  readonly e2eDb: E2ePostgresSchema;
  readonly fixtureFilePath: string;
  readonly page: Page;
};

export const test = base.extend<ElectronFixtures>({
  e2eDb: async ({}, use) => {
    const db = await createE2ePostgresSchema();

    try {
      await assertLocalServicesReady(db);
      await use(db);
    } finally {
      await db.cleanup();
    }
  },

  fixtureFilePath: async ({}, use) => {
    const fixtureDir = join(tmpdir(), `infinity-e2e-file-${crypto.randomUUID()}`);
    const fixturePath = join(fixtureDir, 'smoke-notes.md');

    await mkdir(fixtureDir, { recursive: true });
    await writeFile(
      fixturePath,
      '# Smoke Notes\n\nThis file proves the Playwright file upload flow works.',
      'utf8',
    );

    try {
      await use(fixturePath);
    } finally {
      await rm(fixtureDir, { force: true, recursive: true });
    }
  },

  electronApp: async ({ e2eDb, fixtureFilePath }, use) => {
    const userDataPath = join(tmpdir(), `infinity-e2e-user-data-${crypto.randomUUID()}`);
    const mainEntry = resolve(process.cwd(), 'out/main/index.js');

    await mkdir(userDataPath, { recursive: true });

    const app = await electron.launch({
      args: [mainEntry],
      cwd: process.cwd(),
      env: {
        ...process.env,
        INFINITY_E2E: '1',
        INFINITY_E2E_FILE_PICKER_PATHS: JSON.stringify([fixtureFilePath]),
        INFINITY_POSTGRES_SEARCH_PATH: e2eDb.schemaName,
        INFINITY_USER_DATA_PATH: userDataPath,
      },
    });

    try {
      await use(app);
    } finally {
      await app.close().catch(() => undefined);
      await rm(userDataPath, { force: true, recursive: true });
    }
  },

  page: async ({ electronApp }, use) => {
    const page = await electronApp.firstWindow();
    page.on('console', (message) => {
      if (message.type() === 'error') {
        console.error(`[electron:${message.type()}] ${message.text()}`);
      }
    });

    await use(page);
  },
});

export { expect };

export async function resizeMainWindow(
  electronApp: ElectronApplication,
  width: number,
  height: number,
): Promise<void> {
  await electronApp.evaluate(
    async ({ BrowserWindow }, size) => {
      const [window] = BrowserWindow.getAllWindows();

      if (!window) {
        throw new Error('Main Electron window was not created.');
      }

      window.setSize(size.width, size.height);
    },
    { height, width },
  );
}
```

- [ ] **Step 4: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add tests/e2e/support/postgres.ts tests/e2e/support/services.ts tests/e2e/support/electron-test.ts
git commit -m "test: add electron e2e fixtures"
```

## Task 4: Add Real Theme Switching Polish

**Files:**

- Modify: `src/shared/theme/theme.ts`
- Modify: `src/shared/theme/tokens.css`
- Create: `src/app/theme/AppThemeController.tsx`
- Create: `src/app/theme/index.ts`
- Modify: `src/app/App.tsx`
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Create: `tests/app/theme.test.tsx`
- Modify: `tests/app/settings-surface.test.tsx`

- [ ] **Step 1: Write failing theme tests**

Create `tests/app/theme.test.tsx`:

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { AppThemeController } from '@app/theme';
import { applyTheme, isThemeId } from '@shared/theme/theme';
import type { ElectronBridge } from '@shared/lib/electron-api';

describe('theme helpers', () => {
  it('accepts the shipped theme ids only', () => {
    expect(isThemeId('infinity-dark')).toBe(true);
    expect(isThemeId('infinity-contrast')).toBe(true);
    expect(isThemeId('solarized')).toBe(false);
  });

  it('applies the selected theme to the document element', () => {
    applyTheme('infinity-contrast');

    expect(document.documentElement).toHaveAttribute('data-theme', 'infinity-contrast');
  });
});

describe('AppThemeController', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        appSettings: {
          get: vi.fn().mockResolvedValue({ key: 'theme', value: 'infinity-contrast' }),
          set: vi.fn(),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('loads a persisted theme through typed IPC and applies it', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <AppThemeController />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute('data-theme', 'infinity-contrast'),
    );
  });
});
```

Add to `tests/app/settings-surface.test.tsx`:

```tsx
it('persists and applies a selected theme from interface settings', async () => {
  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <SettingsSurface onClose={vi.fn()} />
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Интерфейс' }));
  fireEvent.change(await screen.findByRole('combobox', { name: 'Тема интерфейса' }), {
    target: { value: 'infinity-contrast' },
  });

  await waitFor(() =>
    expect(window.infinity.appSettings.set).toHaveBeenCalledWith({
      key: 'theme',
      value: 'infinity-contrast',
    }),
  );
  expect(document.documentElement).toHaveAttribute('data-theme', 'infinity-contrast');
});
```

- [ ] **Step 2: Run failing tests**

Run:

```powershell
npm run test -- tests/app/theme.test.tsx tests/app/settings-surface.test.tsx
```

Expected: FAIL because `infinity-contrast`, `isThemeId` and `AppThemeController` do not exist.

- [ ] **Step 3: Implement theme helpers**

Modify `src/shared/theme/theme.ts`:

```ts
export const DEFAULT_THEME_ID = 'infinity-dark';

export const themeIds = ['infinity-dark', 'infinity-contrast'] as const;

export type ThemeId = (typeof themeIds)[number];

export const themeLabels: Record<ThemeId, string> = {
  'infinity-dark': 'Infinity Dark',
  'infinity-contrast': 'Infinity Contrast',
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && themeIds.includes(value as ThemeId);
}

export function applyTheme(themeId: ThemeId = DEFAULT_THEME_ID): void {
  document.documentElement.dataset.theme = themeId;
}
```

- [ ] **Step 4: Add second dark theme tokens**

Modify `src/shared/theme/tokens.css`:

```css
:root[data-theme='infinity-contrast'] {
  color-scheme: dark;
  --color-app-bg: #0c1017;
  --color-app-bg-elevated: #101723;
  --color-surface: #151d2a;
  --color-surface-muted: #202b3d;
  --color-surface-raised: #273348;
  --color-border: #3a4860;
  --color-border-strong: #53627c;
  --color-text: #eef3fb;
  --color-text-muted: #b5bed0;
  --color-text-subtle: #8792a6;
  --color-accent: #7fb0ff;
  --color-accent-strong: #a5c8ff;
  --color-accent-muted: #223d66;
  --color-on-accent: #07111f;
  --color-success: #8ed39a;
  --color-warning: #e4c46a;
  --color-danger: #ef8b8b;
  --color-info: #86bdff;
}
```

Do not duplicate layout variables such as `--top-bar-height`; they remain defined in the default `:root` block.

- [ ] **Step 5: Add app theme controller**

Create `src/app/theme/AppThemeController.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { applyTheme, DEFAULT_THEME_ID, isThemeId } from '@shared/theme/theme';

export const appThemeQueryKey = ['app', 'theme'] as const;

export function AppThemeController(): JSX.Element | null {
  const themeQuery = useQuery({
    queryKey: appThemeQueryKey,
    queryFn: () => window.infinity.appSettings.get({ key: 'theme' }),
  });
  const themeId = isThemeId(themeQuery.data?.value) ? themeQuery.data.value : DEFAULT_THEME_ID;

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  return null;
}
```

Create `src/app/theme/index.ts`:

```ts
export { AppThemeController, appThemeQueryKey } from './AppThemeController';
```

Modify `src/app/App.tsx`:

```tsx
return (
  <InfinityQueryProvider>
    <AppThemeController />
    <AppRouterProvider />
  </InfinityQueryProvider>
);
```

- [ ] **Step 6: Implement settings theme select**

Modify `src/features/settings/settings-panels.tsx` imports:

```ts
import { appThemeQueryKey } from '@app/theme';
import { applyTheme, isThemeId, themeIds, themeLabels } from '@shared/theme/theme';
```

Replace the current `InterfacePanel` theme row with:

```tsx
function InterfacePanel({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const themeQuery = useQuery({
    queryKey: appThemeQueryKey,
    queryFn: () => window.infinity.appSettings.get({ key: 'theme' }),
  });
  const selectedTheme = isThemeId(themeQuery.data?.value) ? themeQuery.data.value : 'infinity-dark';
  const setThemeMutation = useMutation({
    mutationFn: (themeId: (typeof themeIds)[number]) =>
      window.infinity.appSettings.set({ key: 'theme', value: themeId }),
    onSuccess: async (setting) => {
      const themeId = isThemeId(setting.value) ? setting.value : 'infinity-dark';
      applyTheme(themeId);
      await queryClient.invalidateQueries({ queryKey: appThemeQueryKey });
    },
  });

  return (
    <div className={styles.panel}>
      <SettingsRow
        detail={t('routes.settings.languageValue')}
        title={t('routes.settings.language')}
        value={<Globe2 size={18} aria-hidden="true" />}
      />
      <SettingsRow
        detail={themeLabels[selectedTheme]}
        title={t('routes.settings.theme')}
        value={
          <select
            aria-label={t('routes.settings.themeSelect')}
            className={styles.select}
            disabled={!isVisibleInSettingsMode('advanced', currentMode) || setThemeMutation.isPending}
            onChange={(event) => {
              if (isThemeId(event.target.value)) {
                setThemeMutation.mutate(event.target.value);
              }
            }}
            value={selectedTheme}
          >
            {themeIds.map((themeId) => (
              <option key={themeId} value={themeId}>
                {themeLabels[themeId]}
              </option>
            ))}
          </select>
        }
      />
    </div>
  );
}
```

Add a `.select` class to `src/features/settings/SettingsScreen.module.css` using existing input/select visual tokens:

```css
.select {
  min-width: 180px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-muted);
  color: var(--color-text);
  padding: 8px 10px;
  font: inherit;
}
```

- [ ] **Step 7: Add i18n label**

Modify `src/shared/i18n/resources.ts` under `routes.settings`:

```ts
themeSelect: 'Тема интерфейса',
```

- [ ] **Step 8: Run focused tests**

Run:

```powershell
npm run test -- tests/app/theme.test.tsx tests/app/settings-surface.test.tsx
```

Expected: PASS.

- [ ] **Step 9: Commit**

```powershell
git add src/shared/theme src/app/App.tsx src/app/theme src/features/settings src/shared/i18n/resources.ts tests/app/theme.test.tsx tests/app/settings-surface.test.tsx
git commit -m "feat: add smokeable theme switching"
```

## Task 5: Add Main User Flow Smoke Test

**Files:**

- Create: `tests/e2e/first-launch-chat-smoke.spec.ts`

- [ ] **Step 1: Create failing smoke spec**

Create `tests/e2e/first-launch-chat-smoke.spec.ts`:

```ts
import { test, expect } from './support/electron-test';

test('first launch, setup, health, chat, file upload, search and settings flow works', async ({
  e2eDb,
  page,
}) => {
  await expect(page.getByRole('heading', { name: 'Первичная настройка' })).toBeVisible();
  await page.getByRole('button', { name: 'Начать настройку' }).click();
  await expect(page.getByText('Русский')).toBeVisible();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('tab', { name: 'Настроить позже' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Завершить' }).click();

  await expect(page.getByRole('heading', { name: 'Проекты' })).toBeVisible();

  await page.evaluate(() => {
    window.location.hash = '#/health';
  });
  await expect(page.getByRole('heading', { name: 'Состояние приложения' })).toBeVisible();
  await expect(page.getByText('Postgres')).toBeVisible();

  const provider = await e2eDb.seedMockProvider();

  await page.evaluate(() => {
    window.location.hash = '#/projects';
  });
  await expect(page.getByRole('heading', { name: 'Проекты' })).toBeVisible();
  await page.getByRole('link', { name: /Новый проект/ }).click();
  await expect(page.getByRole('heading', { name: 'Создание проекта' })).toBeVisible();

  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Название проекта').fill('E2E Smoke Chat');
  await page.getByLabel('Теги').fill('smoke, e2e');
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('radio', { name: 'E2E Mock Provider' }).check();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Модель чата').selectOption(provider.chatModelId);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Создать проект' }).click();

  await expect(page.getByRole('heading', { name: 'Сессия' })).toBeVisible();
  await expect(page.getByText('Начните разговор')).toBeVisible();

  await page.getByLabel('Напишите сообщение...').fill('smoke ping');
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText('smoke ping')).toBeVisible();
  await expect(page.getByText('Mock ответ: smoke ping')).toBeVisible();

  await page.getByRole('button', { name: 'Прикрепить' }).click();
  await expect(page.getByRole('dialog', { name: 'Файлы проекта' })).toBeVisible();
  await page.getByRole('button', { name: 'Добавить файл' }).click();
  await expect(page.getByText('smoke-notes.md')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Файлы проекта' })).not.toContainText(
    'INFINITY_E2E_FILE_PICKER_PATHS',
  );
  await page.getByRole('button', { name: 'Закрыть файлы' }).click();

  await page.keyboard.press('Control+F');
  await expect(page.getByRole('dialog', { name: 'Поиск по сообщениям' })).toBeVisible();
  await page.getByLabel('Поисковый запрос').fill('smoke');
  await expect(page.getByRole('button', { name: 'Перейти к сообщению' }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+K');
  await page.getByLabel('Команда').fill('настройки');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Настройки' })).toBeVisible();
  await page.getByRole('tab', { name: 'Advanced' }).click();
  await page.getByRole('tab', { name: 'Интерфейс' }).click();
  await page.getByRole('combobox', { name: 'Тема интерфейса' }).selectOption('infinity-contrast');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'infinity-contrast');
});
```

- [ ] **Step 2: Build and run the failing smoke**

Run:

```powershell
npm run test:e2e:build -- tests/e2e/first-launch-chat-smoke.spec.ts
```

Expected before all previous tasks are complete: FAIL because the e2e support layer, theme switch and compiled app are not all wired yet.

- [ ] **Step 3: Make selector-level fixes only if the app has drifted**

If this test fails because a user-facing Russian label changed, update the test to the current i18n label in `src/shared/i18n/resources.ts`. Do not add `data-testid` for controls that already have stable roles and labels.

- [ ] **Step 4: Run smoke again**

Run:

```powershell
npm run test:e2e:build -- tests/e2e/first-launch-chat-smoke.spec.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add tests/e2e/first-launch-chat-smoke.spec.ts
git commit -m "test: cover first launch chat smoke flow"
```

## Task 6: UX Polish For Window Size And Modal Bounds

**Files:**

- Modify: `src/main/index.ts`
- Modify: `tests/main/dev-renderer-url.test.ts`
- Create: `tests/e2e/ux-polish.spec.ts`
- Modify: `src/features/setup/SetupScreen.module.css`
- Modify: `src/features/projects/NewProjectScreen.module.css`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/features/files/FileUploadOverlay.module.css`
- Modify: `src/features/settings/SettingsScreen.module.css`

- [ ] **Step 1: Update main process window expectations first**

Modify `tests/main/dev-renderer-url.test.ts` window-size assertion:

```ts
expect(electronMock.BrowserWindow).toHaveBeenCalledWith(
  expect.objectContaining({
    height: 820,
    minHeight: 620,
    minWidth: 900,
    width: 1280,
  }),
);
```

Rename the test to:

```ts
it('creates the main window with a desktop default size and a usable minimum size', async () => {
```

- [ ] **Step 2: Run focused failing test**

Run:

```powershell
npm run test -- tests/main/dev-renderer-url.test.ts
```

Expected: FAIL because `src/main/index.ts` still uses 1920x1080 as both default and minimum.

- [ ] **Step 3: Implement usable window baseline**

Modify `src/main/index.ts`:

```ts
const defaultWindowSize = {
  height: 820,
  width: 1280,
} as const;

const minimumWindowSize = {
  height: 620,
  width: 900,
} as const;
```

In `createMainWindow()`:

```ts
width: defaultWindowSize.width,
height: defaultWindowSize.height,
minWidth: minimumWindowSize.width,
minHeight: minimumWindowSize.height,
```

- [ ] **Step 4: Add modal bounds e2e**

Create `tests/e2e/ux-polish.spec.ts`:

```ts
import { test, expect, resizeMainWindow } from './support/electron-test';

test('secondary surfaces fit inside the minimum supported window', async ({
  electronApp,
  page,
}) => {
  await resizeMainWindow(electronApp, 900, 700);
  await expect(page.getByRole('heading', { name: 'Первичная настройка' })).toBeVisible();

  await page.getByRole('button', { name: 'Открыть настройки' }).click();
  const dialog = page.getByRole('dialog', { name: 'Настройки' });
  await expect(dialog).toBeVisible();

  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();

  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
});
```

- [ ] **Step 5: Run focused checks**

Run:

```powershell
npm run test -- tests/main/dev-renderer-url.test.ts
```

Expected: PASS.

Run:

```powershell
npm run test:e2e:build -- tests/e2e/ux-polish.spec.ts
```

Expected: PASS. If it fails from overflow, reduce modal max widths/heights in the listed CSS modules with bounded `max-height: min(...)`, `max-width: min(...)`, scrollable bodies and no nested card containers.

- [ ] **Step 6: Commit**

```powershell
git add src/main/index.ts tests/main/dev-renderer-url.test.ts tests/e2e/ux-polish.spec.ts src/features/setup src/features/projects src/features/chat src/features/files src/features/settings
git commit -m "fix: polish desktop window and modal bounds"
```

## Task 7: Document E2E Workflow And Fallback

**Files:**

- Create: `00docs/e2e-playwright-v1.md`
- Modify: `00plans/v1-rough-implementation-plan.md`

- [ ] **Step 1: Write the runbook**

Create `00docs/e2e-playwright-v1.md`:

````markdown
# Playwright Electron E2E v1

## Purpose

The Playwright layer is a smoke/e2e safety net for the main desktop user flows. It does not replace Vitest unit/component coverage.

## Prerequisites

Start the local backend stack:

```powershell
npm run docker:dev:up
```

The tests require:

- Postgres at `127.0.0.1:17001`;
- Qdrant health at `http://127.0.0.1:17002/healthz`;
- file-vault health at `http://127.0.0.1:17003/health`.

## Commands

Build and run e2e:

```powershell
npm run test:e2e:build
```

Run a single spec after a build:

```powershell
npm run test:e2e -- tests/e2e/first-launch-chat-smoke.spec.ts
```

Open the last HTML report:

```powershell
npx playwright show-report
```

## Isolation

Each e2e test uses:

- a temporary Electron `userData` directory through `INFINITY_USER_DATA_PATH`;
- a dedicated Postgres schema through `INFINITY_POSTGRES_SEARCH_PATH`;
- deterministic native file selection through `INFINITY_E2E_FILE_PICKER_PATHS`.

The e2e hooks only activate when `INFINITY_E2E=1`.

## Fallback Decision

Playwright is allowed to remain experimental for v1. If Electron e2e becomes unstable for reasons outside product behavior, keep the `tests/e2e/first-launch-chat-smoke.spec.ts` scenario as a manually run smoke and keep CI/blocking confidence on:

- `npm run typecheck`;
- `npm run lint`;
- `npm run test`;
- `npm run build`.

Do not delete unit or component tests to compensate for e2e flakiness.
````

- [ ] **Step 2: Link the detailed plan from the rough plan**

Under `## Stage 12: Playwright smoke/e2e и UX-polish` in `00plans/v1-rough-implementation-plan.md`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-12-playwright-smoke-e2e-ux-polish-plan.md`.
```

- [ ] **Step 3: Commit**

```powershell
git add 00docs/e2e-playwright-v1.md 00plans/v1-rough-implementation-plan.md
git commit -m "docs: document playwright e2e workflow"
```

## Task 8: Full Stage Verification

**Files:**

- All files changed by Tasks 1-7.

- [ ] **Step 1: Ensure Docker services are available**

Run:

```powershell
npm run docker:dev:ps
```

Expected: Postgres, Qdrant and file-vault are running. If not, run:

```powershell
npm run docker:dev:up
```

- [ ] **Step 2: Run full static and unit/component verification**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

Run:

```powershell
npm run lint
```

Expected: PASS.

Run:

```powershell
npm run test
```

Expected: PASS.

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 3: Run Playwright smoke/e2e**

Run:

```powershell
npm run test:e2e:build
```

Expected: PASS for:

- `tests/e2e/first-launch-chat-smoke.spec.ts`;
- `tests/e2e/ux-polish.spec.ts`.

- [ ] **Step 4: Manual UX spot check**

Run:

```powershell
npm run dev
```

Manual checks:

- First launch still opens setup on an unconfigured profile.
- Setup can complete with `Настроить позже`.
- `/health` shows Postgres, Qdrant, file-vault, providers, models, embeddings, vision and jobs.
- `Новый проект` wizard creates a Chat project when a provider/model exists.
- Chat empty, loading, streaming, error and disabled-provider states are understandable.
- Files overlay shows empty, loading, background job and rejected-file states without local paths or storage keys.
- Search overlay opens with `Ctrl+F` and from command palette.
- Settings opens as centered modal and direct `/settings` route still works.
- Theme switch changes `document.documentElement.dataset.theme`.
- Window at `900x700` has no incoherent text/control overlap in setup, project wizard, chat, files, settings, health and jobs overlays.

Stop the dev server with `Ctrl+C`.

- [ ] **Step 5: Commit verification fixes**

If verification revealed fixes, commit them:

```powershell
git add .
git commit -m "test: stabilize playwright smoke coverage"
```

Do not create an empty commit if no fixes were needed.

## Stage Acceptance Checklist

- [ ] Playwright Test is installed and configured.
- [ ] `npm run test:e2e` and `npm run test:e2e:build` exist.
- [ ] E2E tests launch the production Electron output through Playwright Electron automation.
- [ ] E2E tests use isolated `userData` and isolated Postgres schemas.
- [ ] Native file selection is deterministic only under `INFINITY_E2E=1`.
- [ ] Smoke covers first launch.
- [ ] Smoke covers setup wizard.
- [ ] Smoke covers health screen.
- [ ] Smoke covers create Chat project.
- [ ] Smoke covers opening project/default session.
- [ ] Smoke covers sending a message through the mock provider adapter.
- [ ] Smoke covers uploading a `txt/md` file through the file overlay.
- [ ] Smoke covers searching messages.
- [ ] Smoke covers opening settings.
- [ ] Smoke covers switching theme.
- [ ] UX polish keeps secondary surfaces usable at the supported minimum window size.
- [ ] UI does not reveal local paths, storage keys, service tokens, API keys or connection strings.
- [ ] `00docs/e2e-playwright-v1.md` documents run commands, isolation and fallback.
- [ ] `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` and `npm run test:e2e:build` pass locally.

## Risks And Mitigations

- Risk: Playwright + Electron is slower or flaky on Windows.
  Mitigation: keep workers at `1`, launch built output instead of the dev server, use web-first assertions, collect trace/screenshot/video only on failure and keep the suite as smoke coverage.

- Risk: E2E pollutes developer data.
  Mitigation: every test uses a temp `userData` path and a dedicated Postgres schema. Cleanup drops the schema after closing Electron.

- Risk: File upload blocks on the OS dialog.
  Mitigation: native file selection is routed through an e2e-only adapter guarded by `INFINITY_E2E=1`.

- Risk: Mock provider setup becomes a hidden product feature.
  Mitigation: mock provider rows are seeded directly by Playwright support code in the isolated schema. No renderer UI is added for mock providers.

- Risk: Theme switching expands product scope.
  Mitigation: Stage 12 adds one extra dark token set only to make the existing rough-plan `switch theme` smoke real. It does not add light mode, theming marketplace, custom colors or user-authored themes.

- Risk: E2E failures hide real unit/component failures.
  Mitigation: stage verification keeps `typecheck`, `lint`, `test` and `build` as separate required checks before e2e.

## Self-Review Notes

- Spec coverage: tasks cover Playwright setup, Electron launch, first launch, setup, health, project creation, chat via mock provider, file upload, message search, theme switching, settings, visual state polish and fallback documentation.
- Backend baseline: the plan uses existing Postgres/Qdrant/file-vault services and does not add migrations or new storage.
- Security boundary: renderer continues to use typed preload IPC only; e2e isolation hooks live in main process and are guarded by `INFINITY_E2E=1`.
- Placeholder scan: file paths, commands, labels, env vars, helper names, acceptance checks and commit messages are concrete.
- Type consistency: `INFINITY_POSTGRES_SEARCH_PATH`, `INFINITY_USER_DATA_PATH`, `INFINITY_E2E_FILE_PICKER_PATHS`, `ThemeId`, `appThemeQueryKey` and Playwright fixture names are used consistently across tasks.
