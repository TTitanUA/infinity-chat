import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildManualDevEnv, createNpmRunCommand } from '../../scripts/manual-dev-env.mjs';

const tempDirs: string[] = [];

function createTempUserDataPath(): string {
  const path = mkdtempSync(join(tmpdir(), 'infinity-manual-dev-'));
  tempDirs.push(path);
  return path;
}

describe('manual dev environment', () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const path = tempDirs.pop();

      if (path) {
        rmSync(path, { recursive: true, force: true });
      }
    }
  });

  it('builds an isolated manual dev profile with separate local services', () => {
    const userDataPath = createTempUserDataPath();

    expect(
      buildManualDevEnv({
        INFINITY_USER_DATA_PATH: userDataPath,
      }),
    ).toMatchObject({
      INFINITY_MANUAL_DEV: '1',
      INFINITY_USER_DATA_PATH: userDataPath,
      INFINITY_POSTGRES_HOST: '127.0.0.1',
      INFINITY_POSTGRES_PORT: '17101',
      INFINITY_POSTGRES_DB: 'infinity_chat_manual',
      INFINITY_POSTGRES_USER: 'infinity_manual',
      INFINITY_POSTGRES_PASSWORD: 'infinity_manual_dev',
      INFINITY_QDRANT_URL: 'http://127.0.0.1:17102',
      INFINITY_QDRANT_PORT: '17102',
      INFINITY_FILE_VAULT_URL: 'http://127.0.0.1:17103',
      INFINITY_FILE_VAULT_PORT: '17103',
      INFINITY_FILE_VAULT_TOKEN: 'infinity-manual-file-vault-token',
    });
  });

  it('preserves explicit manual service overrides', () => {
    const userDataPath = createTempUserDataPath();

    expect(
      buildManualDevEnv({
        INFINITY_USER_DATA_PATH: userDataPath,
        INFINITY_POSTGRES_PORT: '17001',
        INFINITY_POSTGRES_DB: 'custom_manual',
        INFINITY_QDRANT_URL: 'http://127.0.0.1:17002',
        INFINITY_FILE_VAULT_URL: 'http://127.0.0.1:17003',
      }),
    ).toMatchObject({
      INFINITY_POSTGRES_PORT: '17001',
      INFINITY_POSTGRES_DB: 'custom_manual',
      INFINITY_QDRANT_URL: 'http://127.0.0.1:17002',
      INFINITY_FILE_VAULT_URL: 'http://127.0.0.1:17003',
    });
  });

  it('wraps npm script execution through cmd on Windows', () => {
    expect(createNpmRunCommand('dev', 'win32')).toEqual({
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', 'npm run dev'],
    });
  });

  it('runs npm directly outside Windows', () => {
    expect(createNpmRunCommand('dev', 'linux')).toEqual({
      command: 'npm',
      args: ['run', 'dev'],
    });
  });
});
