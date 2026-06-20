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
