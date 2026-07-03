import { expect, test } from './support/web-test';

// The built SPA is served from one origin and configured (via the runtime
// override) to reach the @infinity/server test instance on another. A green run
// proves: the SPA bundle boots, builds its HTTP client, and successfully calls
// the backend over HTTP — through a real cross-origin CORS exchange.
test('browser SPA boots and reaches the backend over HTTP', async ({ page, appUrl, serverUrl }) => {
  await page.addInitScript((serverUrlArg: string) => {
    (globalThis as Record<string, unknown>).__INFINITY_CONFIG__ = { serverUrl: serverUrlArg };
  }, serverUrl);

  const rpcSucceeded = page.waitForResponse(
    (response) => /\/rpc\//.test(response.url()) && response.ok(),
    { timeout: 30_000 },
  );

  await page.goto(appUrl);

  await expect(page.locator('#root')).not.toBeEmpty();
  await rpcSucceeded;
});

// Ф6: панель соавтора должна появиться на любом экране story-проекта. Заводим проект напрямую
// через RPC (в обход UI мастера создания — быстрее и меньше флейков), переходим на его хаб по
// hash-роуту и проверяем, что язычок раскрывается в панель с тредом — без sendTurn (в e2e нет LLM).
test('copilot panel opens on a story project screen and creates a thread', async ({
  page,
  appUrl,
  serverUrl,
}) => {
  // Свежий e2e-сервер (изолированная Postgres schema) не проходил мастер первичной настройки —
  // без этого StartupGate редиректит любой маршрут на /setup. providerMode: 'skip' — минимальный
  // валидный вход, реальный провайдер здесь не нужен (мы не отправляем sendTurn).
  const completeSetupResponse = await page.request.post(`${serverUrl}/rpc/setup:complete`, {
    data: { locale: 'ru', dataDirectoryConfirmed: true, providerMode: 'skip' },
  });
  expect(completeSetupResponse.ok()).toBe(true);

  const createStoryResponse = await page.request.post(`${serverUrl}/rpc/projects:createStory`, {
    data: { title: 'Мир для соавтора' },
  });

  expect(createStoryResponse.ok()).toBe(true);
  const createStoryBody = (await createStoryResponse.json()) as {
    readonly ok: true;
    readonly data: { readonly project: { readonly id: string } };
  };
  const projectId = createStoryBody.data.project.id;

  await page.addInitScript((serverUrlArg: string) => {
    (globalThis as Record<string, unknown>).__INFINITY_CONFIG__ = { serverUrl: serverUrlArg };
  }, serverUrl);

  await page.goto(`${appUrl}#/projects/${projectId}`);

  const copilotTab = page.getByRole('button', { name: 'Открыть соавтора' });
  await expect(copilotTab).toBeVisible({ timeout: 30_000 });
  await copilotTab.click();

  const panel = page.getByRole('complementary', { name: 'Соавтор' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Соавтор' })).toBeVisible();

  await panel.getByRole('button', { name: 'Новый тред' }).click();

  await expect(panel.getByRole('combobox', { name: 'Тред соавтора' })).toBeVisible();
  await expect(panel.getByRole('combobox', { name: 'Тред соавтора' }).locator('option')).toHaveCount(1);
});
