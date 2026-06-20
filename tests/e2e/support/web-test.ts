import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { createE2ePostgresSchema, type E2ePostgresSchema } from './postgres';
import { assertLocalServicesReady } from './services';

// Browser e2e harness for the post-migration architecture: a real @infinity/server
// subprocess (against an isolated Postgres schema on the dev stack) + the built web
// SPA served statically + a Chromium page pointed at the server via the runtime
// `window.__INFINITY_CONFIG__` override. Proves the SPA reaches the backend over
// HTTP + CORS — the path the Electron shell and the browser both use.

const repoRoot = process.cwd();
const serverEntry = resolve(repoRoot, 'packages/server/dist/index.js');
const spaDistRoot = resolve(repoRoot, 'packages/web/dist');
const spaEntryPath = '/src/app/index.html';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

type StaticServer = { readonly origin: string; readonly close: () => Promise<void> };
type TestServer = { readonly url: string; readonly close: () => Promise<void> };

type WebFixtures = {
  readonly e2eDb: E2ePostgresSchema;
  readonly staticServer: StaticServer;
  readonly serverUrl: string;
  readonly appUrl: string;
};

async function findFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (address === null || typeof address === 'string') {
        probe.close(() => reject(new Error('Unable to resolve a free port.')));
        return;
      }

      const { port } = address;
      probe.close(() => resolvePort(port));
    });
  });
}

function startStaticServer(rootDir: string): Promise<StaticServer> {
  const server: Server = createServer((request, response) => {
    const rawPath = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
    const filePath = normalize(join(rootDir, rawPath));

    if (filePath !== rootDir && !filePath.startsWith(rootDir + sep)) {
      response.writeHead(403);
      response.end('forbidden');
      return;
    }

    readFile(filePath)
      .then((data) => {
        response.writeHead(200, {
          'content-type': MIME_TYPES[extname(filePath)] ?? 'application/octet-stream',
        });
        response.end(data);
      })
      .catch(() => {
        response.writeHead(404);
        response.end('not found');
      });
  });

  return new Promise((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('Static server did not bind a port.'));
        return;
      }

      resolveServer({
        origin: `http://localhost:${address.port}`,
        close: () =>
          new Promise((resolveClose) => {
            // The browser keeps the asset connections alive; close() alone would
            // hang waiting for them, so force-drop sockets first.
            server.closeAllConnections();
            server.close(() => resolveClose());
          }),
      });
    });
  });
}

async function waitForHealth(url: string, timeoutMs: number): Promise<void> {
  const startedAt = Date.now();
  let lastError = '';

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }

    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }

  throw new Error(`Test server at ${url} never became healthy (${lastError}).`);
}

async function startTestServer(input: {
  readonly schemaName: string;
  readonly corsOrigin: string;
}): Promise<TestServer> {
  const port = await findFreePort();
  const userDataPath = join(tmpdir(), `infinity-web-e2e-${randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });

  const child: ChildProcess = spawn(process.execPath, [serverEntry], {
    cwd: repoRoot,
    env: {
      ...process.env,
      INFINITY_E2E: '1',
      INFINITY_POSTGRES_SEARCH_PATH: input.schemaName,
      INFINITY_SERVER_HOST: '127.0.0.1',
      INFINITY_SERVER_PORT: String(port),
      INFINITY_USER_DATA_PATH: userDataPath,
      INFINITY_QDRANT_URL: process.env.INFINITY_QDRANT_URL ?? 'http://127.0.0.1:17002',
      INFINITY_FILE_VAULT_URL: process.env.INFINITY_FILE_VAULT_URL ?? 'http://127.0.0.1:17003',
      INFINITY_FILE_VAULT_TOKEN:
        process.env.INFINITY_FILE_VAULT_TOKEN ?? 'infinity-dev-file-vault-token',
      INFINITY_CORS_ORIGINS: input.corsOrigin,
    },
    stdio: 'pipe',
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    console.error(`[test-server] ${chunk.toString().trimEnd()}`);
  });

  // `localhost`, not 127.0.0.1: the SPA's index.html CSP allows
  // `connect-src http://localhost:*` only — a 127.0.0.1 URL would be blocked.
  const url = `http://localhost:${port}`;

  try {
    await waitForHealth(url, 30_000);
  } catch (error) {
    child.kill('SIGKILL');
    await rm(userDataPath, { force: true, recursive: true }).catch(() => undefined);
    throw error;
  }

  return {
    url,
    close: async () => {
      child.kill('SIGTERM');
      await new Promise((resolveClose) => {
        child.once('close', () => resolveClose(undefined));
        setTimeout(() => {
          child.kill('SIGKILL');
          resolveClose(undefined);
        }, 5_000);
      });
      await rm(userDataPath, { force: true, recursive: true }).catch(() => undefined);
    },
  };
}

export const test = base.extend<WebFixtures>({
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
  staticServer: async ({}, use) => {
    const server = await startStaticServer(spaDistRoot);
    try {
      await use(server);
    } finally {
      await server.close();
    }
  },

  serverUrl: async ({ e2eDb, staticServer }, use) => {
    const server = await startTestServer({
      schemaName: e2eDb.schemaName,
      corsOrigin: staticServer.origin,
    });
    try {
      await use(server.url);
    } finally {
      await server.close();
    }
  },

  appUrl: async ({ staticServer }, use) => {
    await use(`${staticServer.origin}${spaEntryPath}`);
  },
});

export { expect };
