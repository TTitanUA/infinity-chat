// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { buildPostgresPoolConfig } from '@main/db/postgres';
import type { LocalServicesConfig } from '@main/config/local-services';

const baseConfig: LocalServicesConfig['postgres'] = {
  database: 'infinity_chat',
  host: '127.0.0.1',
  password: 'infinity_dev',
  port: 17001,
  user: 'infinity',
};

describe('Postgres pool config', () => {
  it('adds a validated search path for e2e isolation', () => {
    expect(
      buildPostgresPoolConfig(baseConfig, {
        INFINITY_E2E: '1',
        INFINITY_POSTGRES_SEARCH_PATH: 'infinity_e2e_abc123',
      }),
    ).toMatchObject({
      options: '-c search_path=infinity_e2e_abc123',
    });
  });

  it('ignores search path overrides outside e2e mode', () => {
    expect(
      buildPostgresPoolConfig(baseConfig, {
        INFINITY_POSTGRES_SEARCH_PATH: 'infinity_e2e_abc123',
      }),
    ).not.toHaveProperty('options');
  });

  it('rejects unsafe search path values', () => {
    expect(() =>
      buildPostgresPoolConfig(baseConfig, {
        INFINITY_E2E: '1',
        INFINITY_POSTGRES_SEARCH_PATH: 'public;drop schema public',
      }),
    ).toThrow('Unsafe Postgres search path');
  });
});
