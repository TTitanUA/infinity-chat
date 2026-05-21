# Stage 13 Packaging And Local V1 Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** produce a Windows-first packaged v1 build that can be smoke-tested on a clean profile, restarted with persisted data, backed up locally and released by a short repeatable checklist.

**Architecture:** `electron-vite build` remains the production compile step and writes the main, preload and renderer output into `out`. `electron-builder` packages that compiled output into Windows artifacts without publishing, while Playwright launches the unpacked packaged executable for a clean-profile smoke. Backup/export stays outside the renderer: a Node script shells out to Docker for Postgres/file-vault data and archives the Electron user data directory explicitly selected by the operator.

**Tech Stack:** Electron, electron-vite, electron-builder, Playwright Electron automation, TypeScript, Vitest, Docker Compose, Postgres `pg_dump`, file-vault Docker volume archive, Node ZIP archive writer on Windows.

---

## Sources And Current State

Read before implementation:

- `00docs/development-rules-v1.md` - stage verification commands, Electron security and Docker backend rules.
- `00docs/docker-backend-stack-v1.md` - approved localhost ports, dev/prod compose names and Docker volume names.
- `00docs/e2e-playwright-v1.md` - existing Playwright Electron runbook and isolation rules.
- `00plans/v1-rough-implementation-plan.md` - Stage 13 scope and acceptance criteria.
- `00plans/v1-stage-12-playwright-smoke-e2e-ux-polish-plan.md` - existing Playwright fixtures and e2e strategy.
- `package.json` - current scripts stop at `electron-vite build`, `preview` and e2e.
- `electron.vite.config.ts` - current compiled output goes to the default `out` directory.
- `src/main/index.ts` - packaged builds load `out/renderer/src/app/index.html`; user data comes from `app.getPath('userData')` unless `INFINITY_E2E=1`.
- `tests/e2e/support/postgres.ts` and `tests/e2e/support/services.ts` - reusable isolated Postgres schema and local service preflight helpers.
- `tests/e2e/first-launch-chat-smoke.spec.ts` - existing user-flow smoke to mirror for packaged builds.

Context7 documentation checked:

- `/websites/electron_build` for `electron-builder` config, `files`, Windows `target`, NSIS targets and `directories.output`.
- `/alex8088/electron-vite-docs` for `electron-vite build`, default `out` output and `electron-vite preview`.

Current code already provides:

- Production compile via `npm run build`, which runs typecheck and `electron-vite build`.
- Playwright Electron tests that isolate `userData` via `INFINITY_USER_DATA_PATH`.
- Playwright E2E Postgres schema isolation through `INFINITY_POSTGRES_SEARCH_PATH`.
- Main-process E2E file picker override through `INFINITY_E2E_FILE_PICKER_PATHS`.
- Docker dev/prod compose files for Postgres, Qdrant and file-vault.
- Postgres migrations embedded into the compiled main bundle via Vite raw imports.

Important constraints:

- Do not add Tauri, Electron Forge, Squirrel, MSI, auto-update or signing to v1.
- Do not publish artifacts from local packaging scripts.
- Do not package Docker volumes, local secrets, `.env` files, test artifacts, `00docs`, `00plans` or source tests into the app artifact.
- Do not expose Postgres passwords, Qdrant API keys, file-vault tokens, local user data paths or storage keys in renderer DTOs, screenshots or logs.
- Do not start Docker automatically from the packaged app. Stage 13 verifies that services are ready and documents how the operator starts them.
- Do not delete user data during uninstall for v1 packaging.
- Do not convert Qdrant into canonical backup data. Postgres, file-vault bytes and user data are the minimal local backup set; Qdrant remains rebuildable from canonical rows.

## File Structure

Create:

- `electron-builder.json` - Windows-first electron-builder packaging config.
- `tests/main/packaging/electron-builder-config.test.ts` - config regression tests for packaging boundaries.
- `tests/main/packaging/package-scripts.test.ts` - npm script regression tests for packaging and backup commands.
- `tests/e2e/packaged-v1-smoke.spec.ts` - launches the packaged Windows unpacked executable on a clean profile and relaunches it with the same profile.
- `scripts/run-packaged-e2e.mjs` - finds the packaged executable and runs the packaged Playwright smoke with the correct environment.
- `scripts/local-v1-backup.mjs` - creates a timestamped local backup/export for Postgres, file-vault volume and Electron user data.
- `tests/scripts/local-v1-backup.test.ts` - unit tests for backup argument parsing and generated Docker/Node archive plans.
- `00docs/local-v1-backup.md` - backup/export runbook.
- `00docs/release-checklist-v1.md` - short local v1 release checklist.

Modify:

- `.gitignore` - ignore packaged artifacts and local backups.
- `package.json` and `package-lock.json` - add `electron-builder` and packaging/backup scripts.
- `README.md` - link packaging, backup and release checklist commands.
- `00plans/v1-rough-implementation-plan.md` - link this detailed Stage 13 plan.

Do not modify:

- `migrations/postgres/*`
- `docker-compose.dev.yml`
- `docker-compose.prod.yml`
- `src/preload/index.ts`
- `src/shared/ipc/contracts.ts`
- `src/main/db/postgres-migrations.ts`

## Task 1: Add Electron Builder Packaging Baseline

**Files:**

- Create: `electron-builder.json`
- Create: `tests/main/packaging/electron-builder-config.test.ts`
- Create: `tests/main/packaging/package-scripts.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `.gitignore`

- [ ] **Step 1: Write failing packaging config test**

Create `tests/main/packaging/electron-builder-config.test.ts`:

```ts
// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type ElectronBuilderConfig = {
  readonly appId: string;
  readonly productName: string;
  readonly directories: {
    readonly output: string;
  };
  readonly files: readonly string[];
  readonly asar: boolean;
  readonly publish?: unknown;
  readonly win: {
    readonly target: readonly (
      | string
      | {
          readonly target: string;
          readonly arch?: readonly string[];
        }
    )[];
    readonly requestedExecutionLevel: string;
    readonly signAndEditExecutable: boolean;
  };
  readonly nsis: {
    readonly oneClick: boolean;
    readonly perMachine: boolean;
    readonly allowElevation: boolean;
    readonly allowToChangeInstallationDirectory: boolean;
    readonly runAfterFinish: boolean;
  };
};

function readConfig(): ElectronBuilderConfig {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), 'electron-builder.json'), 'utf8'),
  ) as ElectronBuilderConfig;
}

describe('electron-builder config', () => {
  it('packages the compiled electron-vite output as a Windows desktop app', () => {
    const config = readConfig();

    expect(config.appId).toBe('ua.ttitan.infinity-chat');
    expect(config.productName).toBe('Infinity Chat');
    expect(config.directories.output).toBe('dist');
    expect(config.asar).toBe(true);
    expect(config.publish).toBeNull();
    expect(config.files).toContain('out/**/*');
  });

  it('builds local Windows artifacts without elevated install requirements', () => {
    const config = readConfig();

    expect(config.win.requestedExecutionLevel).toBe('asInvoker');
    expect(config.win.signAndEditExecutable).toBe(false);
    expect(config.win.target).toEqual([
      { target: 'dir', arch: ['x64'] },
      { target: 'nsis', arch: ['x64'] },
    ]);
    expect(config.nsis).toMatchObject({
      allowElevation: false,
      allowToChangeInstallationDirectory: true,
      oneClick: false,
      perMachine: false,
      runAfterFinish: false,
    });
  });

  it('keeps documentation, plans, source tests and local artifacts out of packaged files', () => {
    const config = readConfig();

    expect(config.files).toEqual(
      expect.arrayContaining([
        '!00docs/**/*',
        '!00plans/**/*',
        '!tests/**/*',
        '!coverage/**/*',
        '!playwright-report/**/*',
        '!test-results/**/*',
        '!dist/**/*',
        '!backups/**/*',
        '!docker/**/*',
        '!migrations/**/*',
        '!.env',
        '!.env.*',
        '!*.local',
      ]),
    );
  });
});
```

- [ ] **Step 2: Write failing package script test**

Create `tests/main/packaging/package-scripts.test.ts`:

```ts
// @vitest-environment node

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as {
  readonly devDependencies: Record<string, string>;
  readonly scripts: Record<string, string>;
};

describe('packaging npm scripts', () => {
  it('pins electron-builder as the v1 packager', () => {
    expect(packageJson.devDependencies['electron-builder']).toBe('26.8.1');
  });

  it('exposes local packaging commands that never publish artifacts', () => {
    expect(packageJson.scripts.pack).toBe(
      'npm run build && electron-builder --config electron-builder.json --dir --publish=never',
    );
    expect(packageJson.scripts.dist).toBe(
      'npm run build && electron-builder --config electron-builder.json --win nsis --publish=never',
    );
    expect(packageJson.scripts['dist:win:dir']).toBe(
      'npm run build && electron-builder --config electron-builder.json --win dir --publish=never',
    );
    expect(packageJson.scripts['test:e2e:packaged']).toBe('node scripts/run-packaged-e2e.mjs');
    expect(packageJson.scripts['backup:local:v1']).toBe('node scripts/local-v1-backup.mjs');
  });
});
```

- [ ] **Step 3: Run failing tests**

Run:

```powershell
npm run test -- tests/main/packaging/electron-builder-config.test.ts tests/main/packaging/package-scripts.test.ts
```

Expected: FAIL because `electron-builder.json`, `electron-builder` and the new npm scripts do not exist yet.

- [ ] **Step 4: Install electron-builder**

Run:

```powershell
npm install --save-dev electron-builder@26.8.1
```

Expected: `package.json` and `package-lock.json` include `electron-builder` at exact version `26.8.1`.

- [ ] **Step 5: Add packaging scripts**

Modify `package.json` scripts to include:

```json
{
  "pack": "npm run build && electron-builder --config electron-builder.json --dir --publish=never",
  "dist": "npm run build && electron-builder --config electron-builder.json --win nsis --publish=never",
  "dist:win:dir": "npm run build && electron-builder --config electron-builder.json --win dir --publish=never",
  "test:e2e:packaged": "node scripts/run-packaged-e2e.mjs",
  "backup:local:v1": "node scripts/local-v1-backup.mjs"
}
```

Keep existing `build`, `preview`, `test:e2e`, `test:e2e:build`, `typecheck`, `lint` and `test` scripts unchanged.

- [ ] **Step 6: Create electron-builder config**

Create `electron-builder.json`:

```json
{
  "$schema": "https://www.electron.build/schema.json",
  "appId": "ua.ttitan.infinity-chat",
  "productName": "Infinity Chat",
  "copyright": "Copyright © 2026 TTitanUA",
  "directories": {
    "output": "dist"
  },
  "files": [
    "out/**/*",
    "package.json",
    "!00docs/**/*",
    "!00plans/**/*",
    "!tests/**/*",
    "!coverage/**/*",
    "!playwright-report/**/*",
    "!test-results/**/*",
    "!.e2e/**/*",
    "!dist/**/*",
    "!backups/**/*",
    "!docker/**/*",
    "!migrations/**/*",
    "!src/**/*",
    "!scripts/**/*",
    "!.env",
    "!.env.*",
    "!*.local",
    "!*.log"
  ],
  "asar": true,
  "compression": "normal",
  "publish": null,
  "win": {
    "target": [
      {
        "target": "dir",
        "arch": ["x64"]
      },
      {
        "target": "nsis",
        "arch": ["x64"]
      }
    ],
    "artifactName": "${productName}-${version}-${arch}.${ext}",
    "requestedExecutionLevel": "asInvoker",
    "signAndEditExecutable": false
  },
  "nsis": {
    "oneClick": false,
    "perMachine": false,
    "allowElevation": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true,
    "shortcutName": "Infinity Chat",
    "runAfterFinish": false,
    "deleteAppDataOnUninstall": false
  }
}
```

Note: `win.signAndEditExecutable: false` is a local unsigned v1 workaround for restricted Windows sessions where the `winCodeSign`/rcedit executable editing path can fail on symlink privileges. This also means electron-builder skips executable metadata, icon and execution-level editing for these local unsigned artifacts. Keep `win.requestedExecutionLevel: "asInvoker"` declarative in the config for future signed builds, but do not treat it as applied to v1 local unsigned executables while `signAndEditExecutable` remains `false`.

- [ ] **Step 7: Ignore local release artifacts**

Append to `.gitignore`:

```gitignore
backups/
```

`dist/` is already ignored and remains the electron-builder artifact directory.

- [ ] **Step 8: Run focused checks**

Run:

```powershell
npm run test -- tests/main/packaging/electron-builder-config.test.ts tests/main/packaging/package-scripts.test.ts
```

Expected: PASS.

Run:

```powershell
npm run dist:win:dir
```

Expected: PASS and `dist/win-unpacked/Infinity Chat.exe` exists.

- [ ] **Step 9: Commit**

```powershell
git add package.json package-lock.json electron-builder.json .gitignore tests/main/packaging
git commit -m "chore: add windows packaging baseline"
```

## Task 2: Add Packaged Clean-Profile Smoke And Repeat Launch

**Files:**

- Create: `scripts/run-packaged-e2e.mjs`
- Create: `tests/e2e/packaged-v1-smoke.spec.ts`

- [ ] **Step 1: Create packaged e2e runner**

Create `scripts/run-packaged-e2e.mjs`:

```js
#!/usr/bin/env node

import { access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const packagedExecutablePath = resolve(process.cwd(), 'dist/win-unpacked/Infinity Chat.exe');

async function assertPackagedExecutableExists() {
  try {
    await access(packagedExecutablePath);
  } catch {
    throw new Error(
      `Packaged executable was not found at ${packagedExecutablePath}. Run npm run dist:win:dir first.`,
    );
  }
}

async function runPackagedE2e() {
  await assertPackagedExecutableExists();

  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(
    command,
    ['playwright', 'test', '-c', 'playwright.config.ts', 'tests/e2e/packaged-v1-smoke.spec.ts'],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        INFINITY_E2E_PACKAGED_EXECUTABLE_PATH: packagedExecutablePath,
      },
      stdio: 'inherit',
    },
  );

  const exitCode = await new Promise((resolveExitCode) => {
    child.on('close', resolveExitCode);
  });

  if (exitCode !== 0) {
    process.exit(typeof exitCode === 'number' ? exitCode : 1);
  }
}

runPackagedE2e().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
```

- [ ] **Step 2: Create failing packaged smoke spec**

Create `tests/e2e/packaged-v1-smoke.spec.ts`:

```ts
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright';
import { createE2ePostgresSchema } from './support/postgres';
import { assertLocalServicesReady } from './support/services';

const executablePath = process.env.INFINITY_E2E_PACKAGED_EXECUTABLE_PATH;

test.skip(
  !executablePath,
  'Set INFINITY_E2E_PACKAGED_EXECUTABLE_PATH or run npm run test:e2e:packaged.',
);

async function createFixtureFile(): Promise<{
  readonly cleanup: () => Promise<void>;
  readonly path: string;
}> {
  const fixtureDir = join(tmpdir(), `infinity-packaged-smoke-file-${randomUUID()}`);
  const fixturePath = join(fixtureDir, 'packaged-smoke-notes.md');

  await mkdir(fixtureDir, { recursive: true });
  await writeFile(
    fixturePath,
    '# Packaged Smoke Notes\n\nThis file proves packaged file selection stays deterministic.',
    'utf8',
  );

  return {
    cleanup: () => rm(fixtureDir, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 }),
    path: fixturePath,
  };
}

async function launchPackagedApp(input: {
  readonly fixtureFilePath: string;
  readonly schemaName: string;
  readonly userDataPath: string;
}): Promise<ElectronApplication> {
  if (!executablePath) {
    throw new Error('INFINITY_E2E_PACKAGED_EXECUTABLE_PATH is required.');
  }

  return electron.launch({
    cwd: process.cwd(),
    executablePath,
    env: {
      ...process.env,
      INFINITY_E2E: '1',
      INFINITY_E2E_FILE_PICKER_PATHS: JSON.stringify([input.fixtureFilePath]),
      INFINITY_POSTGRES_SEARCH_PATH: input.schemaName,
      INFINITY_USER_DATA_PATH: input.userDataPath,
    },
  });
}

async function completeSetup(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Первичная настройка' })).toBeVisible();
  await page.getByRole('button', { name: 'Начать настройку' }).click();
  await expect(page.getByText('Русский')).toBeVisible();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('tab', { name: 'Настроить позже' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Завершить' }).click();
  await expect(page.getByRole('heading', { name: 'Проекты' })).toBeVisible();
}

test('packaged app works on a clean profile and keeps data after relaunch', async () => {
  const db = await createE2ePostgresSchema();
  const fixtureFile = await createFixtureFile();
  const userDataPath = join(tmpdir(), `infinity-packaged-smoke-user-data-${randomUUID()}`);
  let app: ElectronApplication | undefined;

  try {
    await mkdir(userDataPath, { recursive: true });
    await assertLocalServicesReady(db);

    app = await launchPackagedApp({
      fixtureFilePath: fixtureFile.path,
      schemaName: db.schemaName,
      userDataPath,
    });

    const page = await app.firstWindow();
    const provider = await db.seedMockProvider();

    await completeSetup(page);

    await page.evaluate(() => {
      window.location.hash = '#/health';
    });
    await expect(page.getByRole('heading', { name: 'Состояние приложения' })).toBeVisible();
    await expect(page.getByText('Postgres')).toBeVisible();
    await expect(page.getByText('Qdrant')).toBeVisible();
    await expect(page.getByText('file-vault')).toBeVisible();

    await page.evaluate(() => {
      window.location.hash = '#/projects';
    });
    await page.getByRole('link', { name: /Новый проект/ }).click();
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByLabel('Название проекта').fill('Packaged Smoke Chat');
    await page.getByLabel('Теги').fill('packaged, smoke');
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByRole('radio', { name: 'E2E Mock Provider' }).check();
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByLabel('Модель чата').selectOption(provider.chatModelId);
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByRole('button', { name: 'Создать проект' }).click();

    await expect(page.getByRole('heading', { name: 'Сессия' })).toBeVisible();
    await page.getByLabel('Напишите сообщение...').fill('packaged smoke ping');
    await page.getByRole('button', { name: 'Отправить' }).click();
    await expect(page.getByText('packaged smoke ping')).toBeVisible();
    await expect(page.getByText('Mock ответ: packaged smoke ping')).toBeVisible();

    await page.getByRole('button', { name: 'Прикрепить' }).click();
    await expect(page.getByRole('dialog', { name: 'Файлы проекта' })).toBeVisible();
    await page.getByRole('button', { name: 'Добавить файл' }).click();
    await expect(page.getByText('packaged-smoke-notes.md')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Файлы проекта' })).not.toContainText(
      userDataPath,
    );
    await page.getByRole('button', { name: 'Закрыть файлы' }).click();

    await app.close();
    app = undefined;

    app = await launchPackagedApp({
      fixtureFilePath: fixtureFile.path,
      schemaName: db.schemaName,
      userDataPath,
    });

    const relaunchedPage = await app.firstWindow();
    await expect(relaunchedPage.getByRole('heading', { name: 'Проекты' })).toBeVisible();
    await expect(relaunchedPage.getByText('Packaged Smoke Chat')).toBeVisible();
  } finally {
    await app?.close().catch(() => undefined);
    await db.cleanup();
    await fixtureFile.cleanup();
    await rm(userDataPath, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
  }
});
```

- [ ] **Step 3: Build the unpacked Windows artifact**

Run:

```powershell
npm run dist:win:dir
```

Expected: PASS and `dist/win-unpacked/Infinity Chat.exe` exists.

- [ ] **Step 4: Run packaged smoke**

Run:

```powershell
npm run test:e2e:packaged
```

Expected: PASS. If it fails because a Russian label changed, update only selectors in `tests/e2e/packaged-v1-smoke.spec.ts` to match `src/shared/i18n/resources.ts`.

- [ ] **Step 5: Commit**

```powershell
git add scripts/run-packaged-e2e.mjs tests/e2e/packaged-v1-smoke.spec.ts
git commit -m "test: add packaged v1 smoke"
```

## Task 3: Add Local Backup Export Script

**Files:**

- Create: `scripts/local-v1-backup.mjs`
- Create: `tests/scripts/local-v1-backup.test.ts`

- [ ] **Step 1: Write failing backup script tests**

Create `tests/scripts/local-v1-backup.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';

const backupModule = await import('../../scripts/local-v1-backup.mjs');
const { buildBackupPlan, parseBackupArgs } = backupModule as {
  readonly buildBackupPlan: (options: {
    readonly backupRoot: string;
    readonly database: string;
    readonly fileVaultVolume: string;
    readonly postgresService: string;
    readonly postgresUser: string;
    readonly userDataPath: string;
  }) => {
    readonly fileVaultArchive: {
      readonly args: readonly string[];
      readonly command: string;
    };
    readonly manifestPath: string;
    readonly postgresDumpPath: string;
    readonly userDataArchive: {
      readonly args: readonly string[];
      readonly command: string;
    };
  };
  readonly parseBackupArgs: (argv: readonly string[]) => {
    readonly backupRoot: string;
    readonly database: string;
    readonly fileVaultVolume: string;
    readonly postgresService: string;
    readonly postgresUser: string;
    readonly userDataPath: string;
  };
};

describe('local v1 backup script', () => {
  it('parses explicit backup arguments', () => {
    expect(
      parseBackupArgs([
        '--user-data',
        'F:\\tmp\\Infinity Chat',
        '--backup-root',
        'F:\\tmp\\infinity-backups',
        '--postgres-user',
        'infinity',
        '--database',
        'infinity_chat',
        '--file-vault-volume',
        'infinity-chat-dev_infinity_file_vault_dev',
      ]),
    ).toEqual({
      backupRoot: 'F:\\tmp\\infinity-backups',
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath: 'F:\\tmp\\Infinity Chat',
    });
  });

  it('requires an explicit user data path', () => {
    expect(() => parseBackupArgs([])).toThrow('Missing required --user-data');
  });

  it('builds commands for Postgres dump, file-vault archive and userData archive', () => {
    const plan = buildBackupPlan({
      backupRoot: 'F:\\tmp\\infinity-backups\\2026-05-21T120000Z',
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath: 'F:\\Users\\dev\\AppData\\Roaming\\Infinity Chat',
    });

    expect(plan.postgresDumpPath).toBe(
      'F:\\tmp\\infinity-backups\\2026-05-21T120000Z\\postgres.dump',
    );
    expect(plan.fileVaultArchive).toEqual({
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--mount',
        'type=volume,source=infinity-chat-dev_infinity_file_vault_dev,target=/data,readonly',
        '--mount',
        'type=bind,source=F:\\tmp\\infinity-backups\\2026-05-21T120000Z,target=/backup',
        'alpine:3.20',
        'tar',
        '-czf',
        '/backup/file-vault.tar.gz',
        '-C',
        '/data',
        '.',
      ],
    });
    expect(plan.userDataArchive.command).toBe('node-internal');
    expect(plan.userDataArchive.args).toContain('zip-directory');
    expect(plan.manifestPath).toBe('F:\\tmp\\infinity-backups\\2026-05-21T120000Z\\manifest.json');
  });
});
```

- [ ] **Step 2: Run failing tests**

Run:

```powershell
npm run test -- tests/scripts/local-v1-backup.test.ts
```

Expected: FAIL because `scripts/local-v1-backup.mjs` does not exist.

- [ ] **Step 3: Implement backup script**

Create `scripts/local-v1-backup.mjs`:

```js
#!/usr/bin/env node

import { createWriteStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function readOption(argv, name) {
  const index = argv.indexOf(name);

  if (index === -1) {
    return undefined;
  }

  const value = argv[index + 1];

  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${name}`);
  }

  return value;
}

function requireOption(argv, name) {
  const value = readOption(argv, name);

  if (!value) {
    throw new Error(`Missing required ${name}`);
  }

  return value;
}

function timestampForPath(date = new Date()) {
  return date.toISOString().replaceAll(':', '').replaceAll('.', '');
}

export function parseBackupArgs(argv) {
  return {
    backupRoot:
      readOption(argv, '--backup-root') ?? join(process.cwd(), 'backups', timestampForPath()),
    database: readOption(argv, '--database') ?? process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    fileVaultVolume:
      readOption(argv, '--file-vault-volume') ??
      process.env.INFINITY_FILE_VAULT_VOLUME ??
      'infinity-chat-dev_infinity_file_vault_dev',
    postgresService: readOption(argv, '--postgres-service') ?? 'postgres',
    postgresUser:
      readOption(argv, '--postgres-user') ?? process.env.INFINITY_POSTGRES_USER ?? 'infinity',
    userDataPath: requireOption(argv, '--user-data'),
  };
}

export function buildBackupPlan(options) {
  const backupRoot = resolve(options.backupRoot);
  const postgresDumpPath = join(backupRoot, 'postgres.dump');
  const userDataZipPath = join(backupRoot, 'user-data.zip');
  const manifestPath = join(backupRoot, 'manifest.json');

  return {
    backupRoot,
    fileVaultArchive: {
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--mount',
        `type=volume,source=${options.fileVaultVolume},target=/data,readonly`,
        '--mount',
        `type=bind,source=${backupRoot},target=/backup`,
        'alpine:3.20',
        'tar',
        '-czf',
        '/backup/file-vault.tar.gz',
        '-C',
        '/data',
        '.',
      ],
    },
    manifestPath,
    postgresDump: {
      command: 'docker',
      args: [
        'compose',
        '-f',
        'docker-compose.dev.yml',
        'exec',
        '-T',
        options.postgresService,
        'pg_dump',
        '-U',
        options.postgresUser,
        '-d',
        options.database,
        '--format=custom',
      ],
    },
    postgresDumpPath,
    userDataArchive:
      process.platform === 'win32'
        ? {
            command: 'node-internal',
            args: ['zip-directory', options.userDataPath, userDataZipPath],
            destinationPath: userDataZipPath,
            internal: 'zip-directory',
            outputFile: 'user-data.zip',
            sourceDir: options.userDataPath,
          }
        : {
            command: 'tar',
            args: ['-czf', join(backupRoot, 'user-data.tar.gz'), '-C', options.userDataPath, '.'],
          },
  };
}

async function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: process.cwd(),
    stdio: options.stdoutFile ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });

  if (options.stdoutFile) {
    child.stdout.pipe(createWriteStream(options.stdoutFile));
  }

  const exitCode = await new Promise((resolveExitCode) => {
    child.on('close', resolveExitCode);
  });

  if (exitCode !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${exitCode}`);
  }
}

async function main() {
  const options = parseBackupArgs(process.argv.slice(2));
  const plan = buildBackupPlan(options);

  await access(options.userDataPath);
  await mkdir(plan.backupRoot, { recursive: true });

  await run(plan.postgresDump.command, plan.postgresDump.args, {
    stdoutFile: plan.postgresDumpPath,
  });
  await run(plan.fileVaultArchive.command, plan.fileVaultArchive.args);
  await run(plan.userDataArchive.command, plan.userDataArchive.args);

  await writeFile(
    plan.manifestPath,
    `${JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        database: options.database,
        fileVaultVolume: options.fileVaultVolume,
        files: [
          'postgres.dump',
          'file-vault.tar.gz',
          process.platform === 'win32' ? 'user-data.zip' : 'user-data.tar.gz',
        ],
        postgresService: options.postgresService,
        postgresUser: options.postgresUser,
        userDataPath: options.userDataPath,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  console.log(`Backup created at ${plan.backupRoot}`);
}

const isMainModule = process.argv[1]
  ? resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])
  : false;

if (isMainModule) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
```

- [ ] **Step 4: Run focused tests**

Run:

```powershell
npm run test -- tests/scripts/local-v1-backup.test.ts
```

Expected: PASS.

- [ ] **Step 5: Run backup script on an explicit test profile**

After `npm run docker:dev:up` and a completed packaged smoke, run:

```powershell
npm run backup:local:v1 -- --user-data "$env:TEMP\infinity-manual-backup-user-data"
```

Expected when the path exists: a timestamped folder under `backups` with `postgres.dump`, `file-vault.tar.gz`, `user-data.zip` and `manifest.json`.

If the path does not exist, create a manual profile first:

```powershell
$env:INFINITY_E2E="1"
$env:INFINITY_USER_DATA_PATH="$env:TEMP\infinity-manual-backup-user-data"
npm run preview
```

Close the preview app after setup completes, then rerun the backup command.

- [ ] **Step 6: Commit**

```powershell
git add scripts/local-v1-backup.mjs tests/scripts/local-v1-backup.test.ts
git commit -m "chore: add local v1 backup export"
```

## Task 4: Document Packaging, Backup And Release Checklist

**Files:**

- Create: `00docs/local-v1-backup.md`
- Create: `00docs/release-checklist-v1.md`
- Modify: `README.md`
- Modify: `00plans/v1-rough-implementation-plan.md`

- [ ] **Step 1: Write backup runbook**

Create `00docs/local-v1-backup.md`:

````markdown
# Local V1 Backup Export

## Purpose

The v1 backup export captures canonical local data needed to move or preserve a local Infinity Chat profile:

- Postgres canonical data as `postgres.dump`;
- file-vault bytes as `file-vault.tar.gz`;
- Electron user data directory as `user-data.zip` on Windows;
- backup metadata as `manifest.json`.

Qdrant data is not part of the minimal backup because semantic indexes are rebuildable from Postgres rows and file-vault bytes.

## Prerequisites

Start the local backend stack:

```powershell
npm run docker:dev:up
```

Check services:

```powershell
npm run docker:dev:ps
```

## Command

Run the backup with an explicit user data path:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

For an isolated verification profile:

```powershell
npm run backup:local:v1 -- --user-data "$env:TEMP\infinity-manual-backup-user-data"
```

The command writes a timestamped folder under `backups`.

## Output

Each backup folder contains:

- `postgres.dump`;
- `file-vault.tar.gz`;
- `user-data.zip`;
- `manifest.json`.

The manifest records the source database, Docker file-vault volume and user data path used for the export.

## Restore Notes

Use `pg_restore` into a clean Postgres database and extract `file-vault.tar.gz` into the file-vault Docker volume. Extract `user-data.zip` into the target Electron user data directory only when the destination profile is closed.

Do not restore over a running Infinity Chat process.
````

- [ ] **Step 2: Write release checklist**

Create `00docs/release-checklist-v1.md`:

````markdown
# Infinity Chat V1 Local Release Checklist

## Preflight

- [ ] `git status --short` has no unrelated working tree changes.
- [ ] Docker Desktop is running on Windows.
- [ ] Local backend stack starts with `npm run docker:dev:up`.
- [ ] Local services are visible with `npm run docker:dev:ps`.
- [ ] No `.env`, service token, API key, local path dump or generated backup folder is staged.

## Verification

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e:build
```

Expected: all commands pass.

## Packaging

Build unpacked Windows artifact:

```powershell
npm run dist:win:dir
```

Expected:

- `dist/win-unpacked/Infinity Chat.exe` exists;
- app opens without a dev server;
- renderer loads from packaged files.

Build installer:

```powershell
npm run dist
```

Expected:

- NSIS artifact exists under `dist`;
- installer does not require administrator elevation;
- uninstall does not delete user data.

## Packaged Smoke

Run:

```powershell
npm run test:e2e:packaged
```

Expected:

- first launch opens setup on a clean profile;
- setup completes;
- health shows Postgres, Qdrant and file-vault;
- Chat project can be created;
- mock provider response is persisted;
- packaged relaunch shows the created project.

## Backup Check

Run backup against a known profile:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

Expected:

- `postgres.dump` exists;
- `file-vault.tar.gz` exists;
- `user-data.zip` exists;
- `manifest.json` exists.

## Manual Windows Spot Check

- [ ] Start packaged `Infinity Chat.exe` from `dist/win-unpacked`.
- [ ] Complete setup on a clean profile.
- [ ] Create a Chat project.
- [ ] Send one message through a mock or configured provider.
- [ ] Close the app.
- [ ] Reopen the app and confirm the project and message remain.
- [ ] Open settings, files, memory, jobs and health overlays.
- [ ] Confirm UI does not show file-vault tokens, API keys, Postgres passwords, connection strings or local storage keys.
````

- [ ] **Step 3: Update README**

Add sections to `README.md` after the local backend stack section:

````markdown
## Packaging

Build the unpacked Windows app:

```powershell
npm run dist:win:dir
```

Run packaged smoke:

```powershell
npm run test:e2e:packaged
```

Build the local NSIS installer:

```powershell
npm run dist
```

## Local Backup

Create a local v1 backup with an explicit user data path:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

See `00docs/local-v1-backup.md` and `00docs/release-checklist-v1.md`.
````

- [ ] **Step 4: Link Stage 13 detailed plan from rough plan**

Under `## Stage 13: Packaging и локальная проверка v1` in `00plans/v1-rough-implementation-plan.md`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-13-packaging-local-v1-verification-plan.md`.
```

- [ ] **Step 5: Commit**

```powershell
git add 00docs/local-v1-backup.md 00docs/release-checklist-v1.md README.md 00plans/v1-rough-implementation-plan.md
git commit -m "docs: add v1 packaging release checklist"
```

## Task 5: Full Stage Verification

**Files:**

- All files changed by Tasks 1-4.

- [ ] **Step 1: Confirm Docker services**

Run:

```powershell
npm run docker:dev:ps
```

Expected: Postgres, Qdrant and file-vault are running. If they are not running, run:

```powershell
npm run docker:dev:up
```

- [ ] **Step 2: Run static and unit/component verification**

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

- [ ] **Step 3: Run existing Electron smoke**

Run:

```powershell
npm run test:e2e:build
```

Expected: PASS for the Stage 12 e2e specs.

- [ ] **Step 4: Run packaging**

Run:

```powershell
npm run dist:win:dir
```

Expected:

- `dist/win-unpacked/Infinity Chat.exe` exists;
- no source tests, `00docs`, `00plans`, `.env` files or `backups` folder are present inside `dist/win-unpacked/resources/app.asar` contents.

Run:

```powershell
npm run dist
```

Expected: PASS and an NSIS installer artifact exists under `dist`.

- [ ] **Step 5: Run packaged clean-profile smoke**

Run:

```powershell
npm run test:e2e:packaged
```

Expected: PASS.

- [ ] **Step 6: Verify backup/export**

Run packaged app with a manual isolated profile:

```powershell
$env:INFINITY_E2E="1"
$env:INFINITY_USER_DATA_PATH="$env:TEMP\infinity-stage13-backup-profile"
.\dist\win-unpacked\Infinity Chat.exe
```

Complete setup, create a Chat project, send one message, then close the app.

Run:

```powershell
npm run backup:local:v1 -- --user-data "$env:TEMP\infinity-stage13-backup-profile"
```

Expected: latest `backups` subfolder contains `postgres.dump`, `file-vault.tar.gz`, `user-data.zip` and `manifest.json`.

- [ ] **Step 7: Manual Windows spot check**

Run:

```powershell
.\dist\win-unpacked\Infinity Chat.exe
```

Manual checks:

- First launch opens setup on a clean profile.
- Setup can complete with `Настроить позже`.
- `/health` shows Postgres, Qdrant, file-vault, providers, models, embeddings, vision and jobs.
- A `Chat` project can be created.
- A message can be sent and persisted.
- Closing and reopening the packaged app preserves project and message data.
- Files, jobs, memory, settings and health overlays fit the desktop window.
- UI does not reveal local paths, storage keys, API keys, file-vault tokens, Postgres passwords or connection strings.

- [ ] **Step 8: Commit verification fixes**

If verification reveals fixes, commit them:

```powershell
git add .
git commit -m "test: stabilize v1 packaged verification"
```

Do not create an empty commit if no fixes were needed.

## Stage Acceptance Checklist

- [ ] `electron-builder` is installed and pinned.
- [ ] `electron-builder.json` packages `out/**/*` and excludes docs, plans, tests, secrets and local artifacts.
- [ ] `npm run pack` builds an unpacked packaged app.
- [ ] `npm run dist:win:dir` creates `dist/win-unpacked/Infinity Chat.exe`.
- [ ] `npm run dist` creates a local Windows NSIS artifact without publishing.
- [ ] Packaged app launches without a dev server.
- [ ] Packaged app uses Electron `userData` and supports isolated `INFINITY_USER_DATA_PATH` for verification.
- [ ] Clean-profile packaged smoke completes setup.
- [ ] Clean-profile packaged smoke verifies Postgres, Qdrant and file-vault readiness.
- [ ] Clean-profile packaged smoke creates a Chat project.
- [ ] Clean-profile packaged smoke sends a message through the mock provider.
- [ ] Packaged relaunch with the same profile shows persisted project data.
- [ ] Postgres migrations apply on the clean e2e schema.
- [ ] Backup/export creates `postgres.dump`.
- [ ] Backup/export creates `file-vault.tar.gz`.
- [ ] Backup/export creates `user-data.zip` on Windows.
- [ ] Backup/export creates `manifest.json`.
- [ ] `00docs/local-v1-backup.md` documents backup/export.
- [ ] `00docs/release-checklist-v1.md` documents the short release checklist.
- [ ] README links packaging and backup commands.
- [ ] `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`, `npm run test:e2e:build`, `npm run dist:win:dir`, `npm run dist` and `npm run test:e2e:packaged` pass locally.

## Risks And Mitigations

- Risk: Windows packaging pulls in source files, docs or local artifacts.
  Mitigation: `electron-builder.json` uses a minimal `files` list, tests assert exclusions and release checklist asks for app artifact inspection.

- Risk: Packaged app starts but still depends on dev server assumptions.
  Mitigation: packaged smoke launches `dist/win-unpacked/Infinity Chat.exe` directly and does not set `ELECTRON_RENDERER_URL`.

- Risk: Local services are unavailable on a clean machine.
  Mitigation: packaged smoke uses `assertLocalServicesReady`; release checklist requires `npm run docker:dev:up` and `npm run docker:dev:ps`.

- Risk: User data verification pollutes a developer's real profile.
  Mitigation: automated smoke always uses `INFINITY_USER_DATA_PATH` and a temporary directory.

- Risk: Backup script captures an unintended profile.
  Mitigation: backup command requires explicit `--user-data`; it does not guess a path.

- Risk: Backup archive contains rebuildable Qdrant data but misses canonical data.
  Mitigation: v1 backup exports Postgres, file-vault and Electron user data. Qdrant remains rebuildable.

- Risk: NSIS installer behavior deletes local user data.
  Mitigation: config sets `deleteAppDataOnUninstall: false`; release checklist verifies uninstall does not delete data.

- Risk: unsigned local Windows packaging tries to download and extract `winCodeSign` for executable editing, which can fail in restricted Windows sessions that cannot create symlinks.
  Mitigation: v1 local artifacts are unsigned and config sets `win.signAndEditExecutable: false` so electron-builder skips the rcedit/winCodeSign executable editing path. Tradeoff: this also disables executable metadata, icon and execution-level editing for local unsigned artifacts. `win.requestedExecutionLevel: "asInvoker"` stays in config as the intended declarative setting for future signed builds, but it is not applied by the skipped executable editing path in v1 local unsigned builds.

## Self-Review Notes

- Spec coverage: tasks cover production build, Electron packaging, clean profile, Docker service readiness, Postgres migrations on clean schema, repeat launch persistence, backup/export and short release checklist.
- Backend baseline: plan uses existing Postgres/Qdrant/file-vault services and does not introduce SQLite, Redis, MinIO, pgvector, LanceDB or another canonical store.
- Security boundary: renderer remains unchanged; packaging, e2e and backup work stays in Node scripts, Playwright and main-process E2E hooks.
- Placeholder scan: no placeholder markers, vague future implementation steps or unspecified file paths remain.
- Type consistency: script names, env vars, artifact paths and test names are consistent across tasks.
