// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildLocalServicesConfig,
  createFileVaultToken,
  defaultDevFileVaultToken,
  localServicePorts,
} from '@main/config/local-services';

describe('local services config', () => {
  it('uses approved localhost ports', () => {
    expect(localServicePorts).toEqual({
      postgres: 17001,
      qdrant: 17002,
      fileVault: 17003,
      pgAdmin: 17004,
    });
  });

  it('builds localhost service URLs', () => {
    expect(buildLocalServicesConfig({ fileVaultToken: 'token' })).toMatchObject({
      postgres: {
        host: '127.0.0.1',
        port: 17001,
        database: 'infinity_chat',
        user: 'infinity',
      },
      qdrant: {
        url: 'http://127.0.0.1:17002',
      },
      fileVault: {
        url: 'http://127.0.0.1:17003',
        token: 'token',
      },
    });
  });

  it('uses the dev file-vault token when no stored or environment token exists', () => {
    expect(buildLocalServicesConfig({ fileVaultToken: '' }).fileVault.token).toBe(
      defaultDevFileVaultToken,
    );
  });

  it('generates a non-empty hidden file-vault token', () => {
    const token = createFileVaultToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43,}$/);
  });
});
