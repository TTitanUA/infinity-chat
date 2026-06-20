import { describe, expect, it } from 'vitest';
import { resolveInfinityConfig } from '@app/transport/bootstrap-infinity';

describe('resolveInfinityConfig', () => {
  it('prefers the runtime server URL over the build-time env and default', () => {
    const config = resolveInfinityConfig({
      runtime: { serverUrl: 'http://localhost:17110' },
      env: { VITE_INFINITY_SERVER_URL: 'http://localhost:9999' },
    });

    expect(config.baseUrl).toBe('http://localhost:17110');
  });

  it('falls back to the build-time env when no runtime override is present', () => {
    const config = resolveInfinityConfig({
      runtime: {},
      env: { VITE_INFINITY_SERVER_URL: 'http://example.test:8080' },
    });

    expect(config.baseUrl).toBe('http://example.test:8080');
  });

  it('falls back to the localhost default when nothing is configured', () => {
    const config = resolveInfinityConfig({ runtime: {}, env: {} });

    expect(config.baseUrl).toBe('http://localhost:17010');
  });

  it('prefers the runtime token and omits an empty token', () => {
    expect(
      resolveInfinityConfig({
        runtime: { apiToken: 'runtime-token' },
        env: { VITE_INFINITY_API_TOKEN: 'env-token' },
      }).token,
    ).toBe('runtime-token');

    expect(resolveInfinityConfig({ runtime: { apiToken: '' }, env: {} })).not.toHaveProperty(
      'token',
    );
    expect(resolveInfinityConfig({ runtime: {}, env: {} })).not.toHaveProperty('token');
  });
});
