import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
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
    env: createPackagedAppEnv(input),
  });
}

function createPackagedAppEnv(input: {
  readonly fixtureFilePath: string;
  readonly schemaName: string;
  readonly userDataPath: string;
}): NodeJS.ProcessEnv {
  const { ELECTRON_RENDERER_URL: _devRendererUrl, ...packagedEnv } = process.env;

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
    await expect(page.getByText('Хранилище файлов')).toBeVisible();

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
    await expect(page.getByText('packaged smoke ping', { exact: true })).toBeVisible();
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
