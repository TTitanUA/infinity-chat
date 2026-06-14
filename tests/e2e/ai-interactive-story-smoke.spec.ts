import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/electron-test';
import type { E2ePostgresSchema } from './support/postgres';
import type { ElectronBridge } from '@shared/lib/electron-api';

type StoryBridgeWindow = Window & {
  readonly infinity: Pick<
    ElectronBridge,
    'journal' | 'projects' | 'storyCharacterAgents' | 'storyCodex' | 'storyScenes'
  >;
};

test('interactive story preparation, runtime, codex, choices and completion flow works', async ({
  e2eDb,
  page,
}) => {
  const provider = await e2eDb.seedMockProvider();

  await completeSetup(page);
  const projectId = await createStoryProject(page, {
    chatModelId: provider.chatModelId,
    name: 'E2E Story Smoke',
  });
  await seedConfiguredStoryRuntimeProject(e2eDb, projectId);

  const route = {
    projectId,
    sessionId: await createStoryScene(page, projectId),
  };
  await navigateToStorySession(page, route);

  await seedCharacterAgent(page, route.projectId);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Подготовка сцены' })).toBeVisible();

  await page.getByLabel('Локация').fill('Кухня на рассвете');
  await page.getByLabel('Участники').fill('Игрок\nАнна');
  await page.getByLabel('Стартовая ситуация').fill('Анна держит чашку и смотрит на закрытое окно.');
  await page.getByLabel('Возможные развития').fill('тихий разговор\nпроверить окно');
  await page.getByLabel('Мягкая длина сцены').fill('3');
  await page.getByLabel('Подключить агента Анна').check();
  await page.getByRole('button', { name: 'Начать сцену' }).click();

  const confirmDialog = page.getByRole('dialog', { name: 'Начать сцену?' });

  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Подтвердить' }).click();
  await failWithRecentJournalErrorsOnVisibleAlert(page, 'Не удалось подготовить сцену.');

  await expect(page.getByLabel('Действие игрока')).toBeVisible();
  await expect(page.getByText('Сцена активна')).toBeVisible();
  await seedSceneCanonEvent(page, route);

  const codexDrawer = page.getByRole('complementary', { name: 'Кодекс истории' });

  await page.getByRole('button', { name: 'Открыть кодекс' }).click();
  await expect(codexDrawer).toBeVisible();
  await expect(codexDrawer.getByText('Анна')).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть кодекс' }).click();
  await expect(codexDrawer).not.toBeVisible();

  await page.getByLabel('Действие игрока').fill('Я спрашиваю Анну, почему чайник уже остыл.');
  await page.getByRole('button', { name: 'Отправить действие' }).click();
  await expect(
    page.getByText('Я спрашиваю Анну, почему чайник уже остыл.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Mock ответ:/u).last()).toBeVisible();

  await page.getByRole('button', { name: 'Сгенерировать варианты' }).click();
  await expect(page.getByRole('button', { name: 'Осмотреться' })).toBeVisible();

  await page.getByRole('button', { name: 'Детали хода' }).last().click();

  const debugDialog = page.getByRole('dialog', { name: 'Детали хода' });

  await expect(debugDialog).toBeVisible();
  await expect(debugDialog.getByText('sceneState')).toBeVisible();
  await expect(debugDialog.getByText('mechanicsUsed').first()).toBeVisible();
  await expect(debugDialog.getByText('choiceGeneration')).toBeVisible();
  await expect(debugDialog.getByText('characterAgents')).toBeVisible();
  await expect(debugDialog.getByText('E2E_PRIVATE_AGENT_NOTE')).not.toBeVisible();
  await debugDialog.getByRole('button', { name: 'Закрыть' }).last().click();
  await expect(debugDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Осмотреться' }).click();
  await expect(
    page.getByText('Я внимательно осматриваюсь и ищу тихую деталь, с которой можно начать.', {
      exact: true,
    }),
  ).toBeVisible();

  const contextButton = page.getByRole('button', { name: /Контекст сцены: \d+%/u });

  await expect(contextButton).toBeVisible();
  await contextButton.click();

  const contextDialog = page.getByRole('dialog', { name: 'Контекст сессии' });

  await expect(contextDialog).toBeVisible();
  await expect(contextDialog.getByText('Story canon').first()).toBeVisible();
  await contextDialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(contextDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Завершить сцену' }).click();

  await expect(page.getByRole('heading', { name: 'Завершение сцены' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Итог сцены' })).toHaveValue(
    /Кухня на рассвете/u,
  );
  await page.getByRole('button', { name: 'Сохранить итог' }).click();
  await clickIfEnabled(page.getByRole('button', { name: 'Применить память' }));
  await clickIfEnabled(page.getByRole('button', { name: 'Применить канон' }));
  await clickIfEnabled(page.getByRole('button', { name: 'Сохранить правки' }));

  await expect(page.getByText('Можно завершать сцену')).toBeVisible();
  await page.getByRole('button', { name: 'Завершить применение' }).click();

  await expect(page.getByText('Сцена завершена')).toBeVisible();
  await expect(page.getByLabel('Действие игрока')).toBeDisabled();

  await expect
    .poll(
      () =>
        page.evaluate(async (projectId) => {
          const api = (window as unknown as StoryBridgeWindow).infinity;
          const events = await api.storyCodex.listEvents({
            projectId,
            sessionId: null,
          });

          return events.map((event) => ({
            sessionId: event.sessionId,
            status: event.status,
            summary: event.summary,
          }));
        }, route.projectId),
      { timeout: 10_000 },
    )
    .toContainEqual({
      sessionId: null,
      status: 'canon',
      summary: 'Анна отмечает холодный чайник.',
    });

  await page.getByRole('button', { name: 'Открыть кодекс' }).click();
  await expect(codexDrawer).toBeVisible();
  await codexDrawer.getByRole('tab', { name: 'События' }).click();
  await expect(codexDrawer.getByText('Анна отмечает холодный чайник.').first()).toBeVisible();
});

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

async function clickIfEnabled(locator: Locator): Promise<void> {
  if (await locator.isEnabled()) {
    await locator.click();
  }
}

async function createStoryProject(
  page: Page,
  input: { readonly chatModelId: string; readonly name: string },
): Promise<string> {
  await page.getByRole('link', { name: /Новый проект/u }).click();
  await expect(page.getByRole('heading', { name: 'Создание проекта' })).toBeVisible();

  await page.getByRole('radio', { name: 'Story' }).check();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Название проекта').fill(input.name);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('radio', { name: 'E2E Mock Provider' }).check();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Модель чата').selectOption(input.chatModelId);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Создать проект' }).click();

  await expect(page.getByRole('heading', { name: input.name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Выбор шаблона истории' })).toBeVisible();
  await page.getByRole('button', { name: 'Slice of life' }).click();
  await expect(page.getByRole('heading', { name: 'Пульт истории' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Открыть черновик' })).toBeVisible();

  return readStoryHubRoute(page).projectId;
}

async function seedConfiguredStoryRuntimeProject(
  db: E2ePostgresSchema,
  projectId: string,
): Promise<void> {
  const timestamp = new Date().toISOString();
  const settings = {
    createdBy: 'ai-interactive-story-smoke',
    settingsVersion: 4,
    story: {
      characterAgentsEnabled: true,
      filesEnabled: false,
      memoryEnabled: true,
      playerRole: 'сосед, который пытается понять, что случилось',
      premise: 'Тихое утро в доме, где все замечают слишком много.',
      tone: 'камерный, настороженно-теплый',
    },
  };
  const result = await db.pool.query(
    `
      UPDATE projects
      SET settings_json = $2::jsonb,
          updated_at = $3
      WHERE id = $1
        AND type = 'interactive-story'
    `,
    [projectId, JSON.stringify(settings), timestamp],
  );

  if (result.rowCount !== 1) {
    throw new Error(`Unable to seed runtime story settings for project ${projectId}.`);
  }
}

async function createStoryScene(page: Page, projectId: string): Promise<string> {
  return page.evaluate(async (inputProjectId) => {
    const api = (window as unknown as StoryBridgeWindow).infinity;
    const session = await api.storyScenes.create({
      projectId: inputProjectId,
      title: 'Сцена 1',
    });

    return session.id;
  }, projectId);
}

async function navigateToStorySession(
  page: Page,
  route: { readonly projectId: string; readonly sessionId: string },
): Promise<void> {
  await page.evaluate((input) => {
    window.location.hash = `#/projects/${encodeURIComponent(input.projectId)}/sessions/${encodeURIComponent(input.sessionId)}`;
  }, route);

  await expect(page.getByRole('heading', { name: 'Подготовка сцены' })).toBeVisible();

  const currentRoute = readStorySessionRoute(page);

  if (currentRoute.projectId !== route.projectId || currentRoute.sessionId !== route.sessionId) {
    throw new Error(`Story session route mismatch after navigation: ${page.url()}`);
  }
}

function readStoryHubRoute(page: Page): { readonly projectId: string } {
  const match = page.url().match(/#\/projects\/([^/?#]+)$/u);

  if (match?.[1] === undefined) {
    throw new Error(`Unable to read story project id from URL: ${page.url()}`);
  }

  return {
    projectId: decodeURIComponent(match[1]),
  };
}

function readStorySessionRoute(page: Page): {
  readonly projectId: string;
  readonly sessionId: string;
} {
  const match = page.url().match(/#\/projects\/([^/]+)\/sessions\/([^/?#]+)/u);

  if (match?.[1] === undefined || match[2] === undefined) {
    throw new Error(`Unable to read story route ids from URL: ${page.url()}`);
  }

  return {
    projectId: decodeURIComponent(match[1]),
    sessionId: decodeURIComponent(match[2]),
  };
}

async function seedCharacterAgent(page: Page, projectId: string): Promise<void> {
  await page.evaluate(
    async (input) => {
      const api = (window as unknown as StoryBridgeWindow).infinity;
      const entity = await api.storyCodex.createEntity({
        projectId: input.projectId,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка, которая замечает тревожные детали.',
        visibility: 'assistant-visible',
        attributes: {
          name: 'Анна',
        },
      });

      await api.storyCharacterAgents.update({
        projectId: input.projectId,
        entityId: entity.id,
        config: {
          boundaries: ['не раскрывать секреты вне сцены'],
          displayName: 'Анна',
          enabled: true,
          goals: ['удержать разговор спокойным'],
          privateNotes: 'E2E_PRIVATE_AGENT_NOTE',
          publicPersona: 'Тихая, внимательная соседка.',
        },
      });
    },
    { projectId },
  );
}

async function seedSceneCanonEvent(
  page: Page,
  route: { readonly projectId: string; readonly sessionId: string },
): Promise<void> {
  await page.evaluate(async (input) => {
    const api = (window as unknown as StoryBridgeWindow).infinity;

    await api.storyCodex.createEvent({
      projectId: input.projectId,
      sessionId: input.sessionId,
      summary: 'Анна отмечает холодный чайник.',
      status: 'canon',
      sceneKey: 'Кухня на рассвете',
      storyTime: 'рассвет',
      entityLinks: [],
    });
  }, route);
}

async function failWithRecentJournalErrorsOnVisibleAlert(
  page: Page,
  alertText: string,
): Promise<void> {
  const alert = page.getByRole('alert').filter({ hasText: alertText });

  try {
    await expect(alert).toBeVisible({ timeout: 1000 });
  } catch {
    return;
  }

  const entries = await page.evaluate(async () => {
    const api = (window as unknown as StoryBridgeWindow).infinity;
    const result = await api.journal.list({ levels: ['error'], limit: 5 });

    return result.entries.map((entry) => ({
      details: entry.details,
      error: entry.error,
      message: entry.message,
    }));
  });

  throw new Error(`Story preparation failed. Recent journal errors: ${JSON.stringify(entries)}`);
}
