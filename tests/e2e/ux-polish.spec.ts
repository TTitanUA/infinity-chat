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

  await page.getByRole('button', { name: 'Открыть настройки' }).click();
  const dialog = page.getByRole('dialog', { name: 'Настройки' });
  await expect(dialog).toBeVisible();

  const box = await dialog.boundingBox();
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
