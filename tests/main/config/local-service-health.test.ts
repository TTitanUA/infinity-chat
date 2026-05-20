// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeLocalServicesHealth } from '@main/config/local-service-health';

describe('probeLocalServicesHealth', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('checks Qdrant and file-vault with an authenticated vault probe', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const value = String(url);

      if (value === 'http://127.0.0.1:17002/healthz') {
        return new Response('healthz check passed', { status: 200 });
      }

      if (value === 'http://127.0.0.1:17003/health') {
        return Response.json({ ok: true });
      }

      if (value === 'http://127.0.0.1:17003/files/__infinity_health_probe__') {
        const authorization = new Headers(init?.headers).get('authorization');

        return new Response('not found', {
          status: authorization === 'Bearer secret-file-vault' ? 404 : 401,
        });
      }

      return new Response('not found', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await probeLocalServicesHealth({
      qdrant: { url: 'http://127.0.0.1:17002', apiKey: 'secret-qdrant' },
      fileVault: { url: 'http://127.0.0.1:17003', token: 'secret-file-vault' },
    });

    expect(result).toEqual({
      qdrant: { status: 'ok' },
      fileVault: { status: 'ok' },
    });
    expect(fetchMock.mock.calls).toEqual([
      [
        'http://127.0.0.1:17002/healthz',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ],
      [
        'http://127.0.0.1:17003/health',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ],
      [
        'http://127.0.0.1:17003/files/__infinity_health_probe__',
        expect.objectContaining({
          headers: expect.any(Headers),
          method: 'HEAD',
          signal: expect.any(AbortSignal),
        }),
      ],
    ]);
  });

  it('reports file-vault error when the authenticated probe is unauthorized', async () => {
    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const value = String(url);

      if (value === 'http://127.0.0.1:17002/healthz') {
        return new Response('healthz check passed', { status: 200 });
      }

      if (value === 'http://127.0.0.1:17003/health') {
        return Response.json({ ok: true });
      }

      if (value === 'http://127.0.0.1:17003/files/__infinity_health_probe__') {
        return new Response('Unauthorized', { status: 401 });
      }

      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    await expect(
      probeLocalServicesHealth({
        qdrant: { url: 'http://127.0.0.1:17002' },
        fileVault: { url: 'http://127.0.0.1:17003', token: 'wrong-token' },
      }),
    ).resolves.toEqual({
      qdrant: { status: 'ok' },
      fileVault: { status: 'error' },
    });
  });

  it('reports errors when service endpoints fail', async () => {
    globalThis.fetch = vi.fn(async () => new Response('down', { status: 503 })) as typeof fetch;

    await expect(
      probeLocalServicesHealth({
        qdrant: { url: 'http://127.0.0.1:17002' },
        fileVault: { url: 'http://127.0.0.1:17003', token: 'token' },
      }),
    ).resolves.toEqual({
      qdrant: { status: 'error' },
      fileVault: { status: 'error' },
    });
  });
});
