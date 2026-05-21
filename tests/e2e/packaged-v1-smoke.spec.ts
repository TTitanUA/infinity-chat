import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright';
import { createE2ePostgresSchema } from './support/postgres';
import { assertLocalServicesReady } from './support/services';

const executablePath = process.env.INFINITY_E2E_PACKAGED_EXECUTABLE_PATH;
const PACKAGED_APP_SYSTEM_ENV_KEYS = [
  'PATH',
  'Path',
  'SystemRoot',
  'WINDIR',
  'TEMP',
  'TMP',
  'LOCALAPPDATA',
  'APPDATA',
  'USERPROFILE',
  'COMSPEC',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
] as const;
const PACKAGED_APP_INFINITY_ENV_KEYS = [
  'INFINITY_POSTGRES_HOST',
  'INFINITY_POSTGRES_PORT',
  'INFINITY_POSTGRES_DB',
  'INFINITY_POSTGRES_USER',
  'INFINITY_POSTGRES_PASSWORD',
  'INFINITY_QDRANT_URL',
  'INFINITY_QDRANT_API_KEY',
  'INFINITY_FILE_VAULT_URL',
  'INFINITY_FILE_VAULT_TOKEN',
] as const;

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

  try {
    await mkdir(fixtureDir, { recursive: true });
    await writeFile(
      fixturePath,
      '# Packaged Smoke Notes\n\nThis file proves packaged file selection stays deterministic.',
      'utf8',
    );
  } catch (error) {
    await rm(fixtureDir, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
    throw error;
  }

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
    env: createPackagedAppEnv(input),
  });
}

function createPackagedAppEnv(input: {
  readonly fixtureFilePath: string;
  readonly schemaName: string;
  readonly userDataPath: string;
}): Record<string, string> {
  const packagedEnv: Record<string, string> = {};

  for (const key of PACKAGED_APP_SYSTEM_ENV_KEYS) {
    const value = process.env[key];

    if (value !== undefined) {
      packagedEnv[key] = value;
    }
  }

  for (const key of PACKAGED_APP_INFINITY_ENV_KEYS) {
    const value = process.env[key];

    if (value !== undefined) {
      packagedEnv[key] = value;
    }
  }

  return {
    ...packagedEnv,
    INFINITY_E2E: '1',
    INFINITY_E2E_FILE_PICKER_PATHS: JSON.stringify([input.fixtureFilePath]),
    INFINITY_POSTGRES_SEARCH_PATH: input.schemaName,
    INFINITY_USER_DATA_PATH: input.userDataPath,
  };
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
  const userDataPath = join(tmpdir(), `infinity-packaged-smoke-user-data-${randomUUID()}`);
  let app: ElectronApplication | undefined;
  let fixtureFile:
    | {
        readonly cleanup: () => Promise<void>;
        readonly path: string;
      }
    | undefined;

  try {
    fixtureFile = await createFixtureFile();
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
    await expect(page.getByText('Хранилище файлов')).toBeVisible();

    await page.evaluate(() => {
      window.location.hash = '#/projects';
    });
    await expect(page.getByRole('heading', { name: 'Проекты' })).toBeVisible();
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
    await expect(page.getByText('packaged smoke ping', { exact: true })).toBeVisible();
    await expect(page.getByText('Mock ответ: packaged smoke ping')).toBeVisible();

    await page.getByRole('button', { name: 'Прикрепить' }).click();
    await expect(page.getByRole('dialog', { name: 'Файлы проекта' })).toBeVisible();
    await page.getByRole('button', { name: 'Добавить файл' }).click();
    await expect(page.getByText('packaged-smoke-notes.md')).toBeVisible();
    const filesDialog = page.getByRole('dialog', { name: 'Файлы проекта' });
    await expect(filesDialog).not.toContainText(userDataPath);
    await expect(filesDialog).not.toContainText(fixtureFile.path);
    await expect(filesDialog).not.toContainText(dirname(fixtureFile.path));
    await expect(filesDialog).not.toContainText('INFINITY_E2E_FILE_PICKER_PATHS');
    await expect(filesDialog).not.toContainText(db.schemaName);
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
    await Promise.allSettled([
      app?.close(),
      db.cleanup(),
      fixtureFile?.cleanup(),
      rm(userDataPath, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 }),
    ]);
  }
});
