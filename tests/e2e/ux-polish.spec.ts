import { expect, resizeMainWindow, test } from './support/electron-test';

test('secondary surfaces fit inside the minimum supported window', async ({
  electronApp,
  page,
}) => {
  await resizeMainWindow(electronApp, 900, 620);
  await expect
    .poll(() =>
      page.evaluate(() => ({
        height: window.innerHeight,
        width: window.innerWidth,
      })),
    )
    .toEqual({
      height: 620,
      width: 900,
    });

  await expect(page.getByRole('heading', { name: 'Первичная настройка' })).toBeVisible();
  await page.getByRole('button', { name: 'Начать настройку' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('tab', { name: 'Настроить позже' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Завершить' }).click();
  await expect(page.getByRole('heading', { name: 'Проекты' })).toBeVisible();

  await page.evaluate(() => {
    window.location.hash = '#/settings';
  });
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();

  const settingsScreen = page.locator('section[aria-labelledby="settings-title"]');
  const box = await settingsScreen.boundingBox();
  const viewport = await page.evaluate(() => ({
    height: window.innerHeight,
    width: window.innerWidth,
  }));

  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
});
