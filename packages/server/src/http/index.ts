import { pathToFileURL } from 'node:url';
import { createMainBackend } from '@main/backend';
import { createHttpServer } from './server';

const defaultHost = '127.0.0.1';
const defaultPort = 17010;

function parsePort(value: string | undefined): number {
  if (value === undefined) {
    return defaultPort;
  }

  const parsed = Number.parseInt(value, 10);

  return Number.isFinite(parsed) ? parsed : defaultPort;
}

function parseCorsOrigins(value: string | undefined): readonly string[] | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }

  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');
}

export async function startServer(): Promise<void> {
  const host = process.env.INFINITY_SERVER_HOST ?? defaultHost;
  const port = parsePort(process.env.INFINITY_SERVER_PORT);
  const userDataPath = process.env.INFINITY_USER_DATA_PATH ?? process.cwd();

  const backend = await createMainBackend({ userDataPath });
  const app = await createHttpServer({
    services: backend.services,
    apiToken: process.env.INFINITY_API_TOKEN,
    corsOrigins: parseCorsOrigins(process.env.INFINITY_CORS_ORIGINS),
  });

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    try {
      await app.close();
      await backend.dispose();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ host, port });
  console.log(`infinity server listening on http://${host}:${port}`);
}

const invokedAsEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedAsEntry) {
  startServer().catch((error: unknown) => {
    console.error('Failed to start infinity server.', error);
    process.exit(1);
  });
}
