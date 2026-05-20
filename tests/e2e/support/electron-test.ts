import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { _electron as electron, type ElectronApplication } from 'playwright';
import { createE2ePostgresSchema, type E2ePostgresSchema } from './postgres';
import { assertLocalServicesReady } from './services';

type ElectronFixtures = {
  readonly e2eDb: E2ePostgresSchema;
  readonly electronApp: ElectronApplication;
  readonly fixtureFilePath: string;
  readonly page: Page;
};

export const test = base.extend<ElectronFixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires object destructuring for fixture dependencies.
  e2eDb: async ({}, use) => {
    const db = await createE2ePostgresSchema();

    try {
      await assertLocalServicesReady(db);
      await use(db);
    } finally {
      await db.cleanup();
    }
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright requires object destructuring for fixture dependencies.
  fixtureFilePath: async ({}, use) => {
    const fixtureDir = join(tmpdir(), `infinity-e2e-file-${randomUUID()}`);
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
      await rm(fixtureDir, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
    }
  },

  electronApp: async ({ e2eDb, fixtureFilePath }, use) => {
    const userDataPath = join(tmpdir(), `infinity-e2e-user-data-${randomUUID()}`);
    const mainEntry = resolve(process.cwd(), 'out/main/index.js');
    let app: ElectronApplication | undefined;

    try {
      await mkdir(userDataPath, { recursive: true });

      app = await electron.launch({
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

      await use(app);
    } finally {
      await app?.close().catch(() => undefined);
      await rm(userDataPath, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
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
