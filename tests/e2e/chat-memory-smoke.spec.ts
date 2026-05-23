import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/electron-test';

test('memory create extract review and runtime context loop works with mock provider', async ({
  e2eDb,
  page,
}) => {
  const provider = await e2eDb.seedMockProvider();
  const pinnedContent = 'Pinned smoke memory: always mention the blue lantern.';
  const extractedContent = 'Approved smoke memory: prefer numbered summaries.';
  const projectName = 'E2E Memory Smoke';

  await completeSetup(page);
  await createChatProject(page, {
    chatModelId: provider.chatModelId,
    name: projectName,
  });

  await openMemoryDrawer(page);
  await createPinnedMemory(page, pinnedContent);
  await sendChatMessage(page, 'memory smoke ping');
  await expect(page.getByText('Mock ответ: memory smoke ping')).toBeVisible();

  await assertLatestMemoryContext(page, [pinnedContent]);

  await sendChatMessage(page, `Запомни: ${extractedContent}`);
  await expect(page.getByText(`Mock ответ: Запомни: ${extractedContent}`)).toBeVisible();

  const drawer = await openMemoryDrawer(page);
  await drawer.getByRole('button', { name: 'Найти кандидаты' }).click();
  await e2eDb.waitForPendingMemoryCandidate({
    content: extractedContent,
    projectName,
  });
  // The open drawer can keep a cached empty candidates query; the extraction action is idempotent
  // and invalidates memory queries after enqueueing.
  await drawer.getByRole('button', { name: 'Найти кандидаты' }).click();
  await drawer.getByRole('tab', { name: 'Кандидаты' }).click();
  await expect(drawer.getByText(extractedContent)).toBeVisible();
  await page.getByRole('button', { name: `Открыть кандидата: ${extractedContent}` }).click();
  await page.getByLabel('Закрепить после подтверждения').check();
  await page.getByRole('button', { name: 'Подтвердить с правками' }).click();
  await drawer.getByRole('tab', { name: 'Записи' }).click();
  await expect(drawer.getByText(extractedContent)).toBeVisible();

  await sendChatMessage(page, 'second memory smoke ping');
  await expect(page.getByText('Mock ответ: second memory smoke ping')).toBeVisible();

  await assertLatestMemoryContext(page, [pinnedContent, extractedContent]);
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

async function createChatProject(
  page: Page,
  input: { readonly chatModelId: string; readonly name: string },
): Promise<void> {
  await page.getByRole('link', { name: /Новый проект/ }).click();
  await expect(page.getByRole('heading', { name: 'Создание проекта' })).toBeVisible();

  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Название проекта').fill(input.name);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('radio', { name: 'E2E Mock Provider' }).check();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Модель чата').selectOption(input.chatModelId);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Создать проект' }).click();

  await expect(page.getByRole('heading', { name: 'Сессия' })).toBeVisible();
  await expect(page.getByText('Начните разговор')).toBeVisible();
}

async function openMemoryDrawer(page: Page): Promise<Locator> {
  const drawer = page.getByRole('complementary', { name: 'Память проекта' });

  if (await drawer.isVisible()) {
    return drawer;
  }

  await page.keyboard.press('Control+K');
  await page.getByLabel('Команда').fill('Открыть память');
  await page.keyboard.press('Enter');
  await expect(drawer).toBeVisible();

  return drawer;
}

async function createPinnedMemory(page: Page, content: string): Promise<void> {
  await page.getByRole('button', { name: 'Добавить запись памяти' }).click();

  const dialog = page.getByRole('dialog', { name: 'Новая запись памяти' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Новая запись памяти').fill(content);
  await dialog.getByLabel('Закрепить').check();
  await dialog.getByRole('button', { name: 'Добавить' }).click();

  await expect(dialog).not.toBeVisible();
  await expect(page.getByText(content)).toBeVisible();
}

async function sendChatMessage(page: Page, content: string): Promise<void> {
  const drawer = page.getByRole('complementary', { name: 'Память проекта' });

  if (await drawer.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
  }

  await page.getByLabel('Напишите сообщение...').fill(content);
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText(content, { exact: true })).toBeVisible();
}

async function assertLatestMemoryContext(
  page: Page,
  expectedPreviews: readonly string[],
): Promise<void> {
  const drawer = await openMemoryDrawer(page);

  await drawer.getByRole('tab', { name: 'Контекст' }).click();
  await expect(drawer.getByText('Память включена')).toBeVisible();

  for (const preview of expectedPreviews) {
    await expect(drawer.getByText(preview)).toBeVisible();
  }
}
