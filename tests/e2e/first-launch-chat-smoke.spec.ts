import { dirname } from 'node:path';
import { expect, test } from './support/electron-test';

test('first launch, setup, health, chat, file upload, search and settings flow works', async ({
  e2eDb,
  fixtureFilePath,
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
  await expect(page.getByText('smoke ping', { exact: true })).toBeVisible();
  await expect(page.getByText('Mock ответ: smoke ping')).toBeVisible();

  await page.getByRole('button', { name: 'Прикрепить' }).click();
  const filesDialog = page.getByRole('dialog', { name: 'Файлы проекта' });
  await expect(filesDialog).toBeVisible();
  await page.getByRole('button', { name: 'Добавить файл' }).click();
  await expect(page.getByText('smoke-notes.md')).toBeVisible();
  await expect(filesDialog).not.toContainText(fixtureFilePath);
  await expect(filesDialog).not.toContainText(dirname(fixtureFilePath));
  await expect(filesDialog).not.toContainText('infinity_e2e_');
  await expect(filesDialog).not.toContainText('INFINITY_E2E_FILE_PICKER_PATHS');
  await expect(filesDialog).not.toContainText('INFINITY_USER_DATA_PATH');
  await expect(filesDialog).not.toContainText('INFINITY_POSTGRES_SEARCH_PATH');
  await page.getByRole('button', { name: 'Закрыть файлы' }).click();

  await page.keyboard.press('Control+F');
  await expect(page.getByRole('dialog', { name: 'Поиск по сообщениям' })).toBeVisible();
  await page.getByLabel('Поисковый запрос').fill('smoke');
  await expect(page.getByRole('button', { name: 'Перейти к сообщению' }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+K');
  await page.getByLabel('Команда').fill('настройки');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('tab', { name: 'Интерфейс' })).not.toBeVisible();
  await expect(page.getByRole('tab', { name: 'Эксперт' })).not.toBeVisible();

  await page.getByRole('tab', { name: 'Провайдеры' }).click();
  const mockProviderRow = page.getByText('E2E Mock Provider', { exact: true }).locator('xpath=../..');
  await expect(mockProviderRow).toBeVisible();
  const makeDefaultProviderButton = mockProviderRow.getByRole('button', {
    name: 'Сделать по умолчанию E2E Mock Provider',
  });
  await expect(makeDefaultProviderButton).toBeVisible();
  await makeDefaultProviderButton.click();
  await expect(mockProviderRow.getByText('По умолчанию')).toBeVisible();
  await expect(makeDefaultProviderButton).not.toBeVisible();

  await page.getByRole('tab', { name: 'Модели' }).click();
  await expect(page.getByRole('combobox', { name: 'Текущий провайдер' })).toHaveValue(
    provider.providerId,
  );
  await page.getByRole('button', { name: 'Добавить модель' }).click();
  const addModelDialog = page.getByRole('dialog', { name: 'Добавить модель' });
  await expect(addModelDialog).toBeVisible();
  await addModelDialog.getByRole('combobox', { name: 'ID модели провайдера' }).fill('e2e/manual-chat');
  await addModelDialog.getByRole('button', { name: 'Продолжить' }).click();
  await expect(addModelDialog.getByRole('textbox', { name: 'Отображаемое название' })).toHaveValue(
    'e2e/manual-chat',
  );
  await expect(addModelDialog.getByRole('spinbutton', { name: 'Контекстное окно' })).toHaveValue(
    '8096',
  );
  await addModelDialog
    .getByRole('textbox', { name: 'Отображаемое название' })
    .fill('E2E Manual Chat');
  await addModelDialog.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.getByText('E2E Manual Chat')).toBeVisible();

  await page.getByRole('tab', { name: 'Общие' }).click();
  await page.getByRole('tab', { name: 'Advanced' }).click();
  await page.getByRole('combobox', { name: 'Тема интерфейса' }).selectOption('infinity-contrast');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'infinity-contrast');
});
