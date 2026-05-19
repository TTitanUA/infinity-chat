import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';

const host = process.env.FILE_VAULT_HOST ?? '0.0.0.0';
const port = Number.parseInt(process.env.FILE_VAULT_PORT ?? '8080', 10);
const dataDir = process.env.FILE_VAULT_DATA_DIR ?? '/data';
const token = process.env.FILE_VAULT_TOKEN;

if (!token) {
  throw new Error('FILE_VAULT_TOKEN is required');
}

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

function sendError(response, statusCode, message) {
  sendJson(response, statusCode, { error: message });
}

function isAuthorized(request) {
  const header = request.headers.authorization;

  if (!header?.startsWith('Bearer ')) {
    return false;
  }

  const supplied = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(token);

  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function parseFileId(url) {
  const match = /^\/files\/([^/?#]+)$/.exec(url.pathname);

  if (!match) {
    return null;
  }

  const fileId = decodeURIComponent(match[1]);

  if (!/^[A-Za-z0-9._-]{1,128}$/.test(fileId)) {
    return null;
  }

  return fileId;
}

function filePathFor(fileId) {
  return join(dataDir, basename(fileId));
}

async function handlePut(request, response, fileId) {
  const targetPath = filePathFor(fileId);
  const temporaryPath = `${targetPath}.${randomUUID()}.tmp`;
  const hash = createHash('sha256');
  let sizeBytes = 0;

  request.on('data', (chunk) => {
    sizeBytes += chunk.length;
    hash.update(chunk);
  });

  try {
    await pipeline(request, createWriteStream(temporaryPath, { flags: 'wx' }));
    await rename(temporaryPath, targetPath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }

  sendJson(response, 201, {
    fileId,
    sha256: hash.digest('hex'),
    sizeBytes,
  });
}

async function handleGet(response, fileId) {
  const targetPath = filePathFor(fileId);
  const fileStat = await stat(targetPath);

  response.writeHead(200, {
    'content-length': fileStat.size,
    'content-type': 'application/octet-stream',
  });

  await pipeline(createReadStream(targetPath), response);
}

async function handleHead(response, fileId) {
  const targetPath = filePathFor(fileId);
  const fileStat = await stat(targetPath);

  response.writeHead(200, {
    'content-length': fileStat.size,
    'content-type': 'application/octet-stream',
  });
  response.end();
}

async function handleDelete(response, fileId) {
  await rm(filePathFor(fileId), { force: true });
  response.writeHead(204);
  response.end();
}

await mkdir(dataDir, { recursive: true });

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);

    if (request.method === 'GET' && url.pathname === '/health') {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (!isAuthorized(request)) {
      sendError(response, 401, 'Unauthorized');
      return;
    }

    const fileId = parseFileId(url);

    if (!fileId) {
      sendError(response, 404, 'Not found');
      return;
    }

    if (request.method === 'PUT') {
      await handlePut(request, response, fileId);
      return;
    }

    if (request.method === 'GET') {
      await handleGet(response, fileId);
      return;
    }

    if (request.method === 'HEAD') {
      await handleHead(response, fileId);
      return;
    }

    if (request.method === 'DELETE') {
      await handleDelete(response, fileId);
      return;
    }

    sendError(response, 405, 'Method not allowed');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      sendError(response, 404, 'Not found');
      return;
    }

    sendError(response, 500, 'Internal server error');
  }
});

server.listen(port, host, () => {
  console.log(`file-vault listening on ${host}:${port}`);
});
