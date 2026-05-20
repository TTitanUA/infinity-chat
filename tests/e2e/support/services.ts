import type { E2ePostgresSchema } from './postgres';

async function expectHttpOk(url: string, label: string): Promise<void> {
  try {
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`${label} returned HTTP ${response.status}.`);
    }
  } catch (error) {
    throw new Error(
      `${label} is unavailable at ${url}. Run npm run docker:dev:up before npm run test:e2e:build.`,
      { cause: error },
    );
  }
}

export async function assertLocalServicesReady(db: E2ePostgresSchema): Promise<void> {
  try {
    await db.pool.query('SELECT 1');
  } catch (error) {
    throw new Error(
      'Postgres is unavailable on the configured Infinity Chat dev port. Run npm run docker:dev:up before npm run test:e2e:build.',
      { cause: error },
    );
  }

  await expectHttpOk('http://127.0.0.1:17002/healthz', 'Qdrant');
  await expectHttpOk('http://127.0.0.1:17003/health', 'file-vault');
}
