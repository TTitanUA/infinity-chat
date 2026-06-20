import { describe, expect, it } from 'vitest';
import {
  resolveProviderLoopbackHost,
  rewriteLoopbackHost,
} from '@main/providers/provider-loopback';

describe('rewriteLoopbackHost', () => {
  const gateway = 'host.docker.internal';

  it('rewrites loopback hosts to the gateway, preserving port and path', () => {
    expect(rewriteLoopbackHost('http://127.0.0.1:1234/v1', gateway)).toBe(
      'http://host.docker.internal:1234/v1',
    );
    expect(rewriteLoopbackHost('http://localhost:1234/v1', gateway)).toBe(
      'http://host.docker.internal:1234/v1',
    );
    expect(rewriteLoopbackHost('http://0.0.0.0:8080', gateway)).toBe(
      'http://host.docker.internal:8080/',
    );
    expect(rewriteLoopbackHost('http://[::1]:1234/v1', gateway)).toBe(
      'http://host.docker.internal:1234/v1',
    );
  });

  it('leaves non-loopback hosts untouched', () => {
    expect(rewriteLoopbackHost('https://api.openai.com/v1', gateway)).toBe(
      'https://api.openai.com/v1',
    );
    expect(rewriteLoopbackHost('http://192.168.1.50:1234/v1', gateway)).toBe(
      'http://192.168.1.50:1234/v1',
    );
  });

  it('is a no-op when the gateway is unset or the URL is invalid', () => {
    expect(rewriteLoopbackHost('http://127.0.0.1:1234/v1', undefined)).toBe(
      'http://127.0.0.1:1234/v1',
    );
    expect(rewriteLoopbackHost('http://127.0.0.1:1234/v1', '')).toBe('http://127.0.0.1:1234/v1');
    expect(rewriteLoopbackHost('not-a-url', gateway)).toBe('not-a-url');
  });
});

describe('resolveProviderLoopbackHost', () => {
  it('reads INFINITY_PROVIDER_LOOPBACK_HOST, trimming, treating blank as unset', () => {
    expect(resolveProviderLoopbackHost({ INFINITY_PROVIDER_LOOPBACK_HOST: 'host.docker.internal' })).toBe(
      'host.docker.internal',
    );
    expect(
      resolveProviderLoopbackHost({ INFINITY_PROVIDER_LOOPBACK_HOST: '  host.docker.internal  ' }),
    ).toBe('host.docker.internal');
    expect(resolveProviderLoopbackHost({ INFINITY_PROVIDER_LOOPBACK_HOST: '   ' })).toBeUndefined();
    expect(resolveProviderLoopbackHost({})).toBeUndefined();
  });
});
