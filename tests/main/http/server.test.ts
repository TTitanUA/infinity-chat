import { describe, expect, it } from 'vitest';
import { createHttpServer } from '@main/http/server';
import type { BackendServices } from '@main/services';

// createHandlers only builds closures over `services`; it never touches them at
// registration time, so a near-empty stub is enough for transport-level assertions.
// A no-op journal lets the executor's error path complete cleanly (channels that
// reach a missing service return an `ok: false` envelope instead of crashing).
const stubServices = {
  journal: { record: async () => undefined },
} as unknown as BackendServices;

describe('HTTP server transport', () => {
  it('serves an unauthenticated /health liveness probe', async () => {
    const app = await createHttpServer({ services: stubServices });

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });

    await app.close();
  });

  it('registers a POST route per channel and 404s unknown channels', async () => {
    const app = await createHttpServer({ services: stubServices });

    const known = await app.inject({ method: 'POST', url: '/rpc/health:get', payload: {} });
    const unknown = await app.inject({ method: 'POST', url: '/rpc/not:a-channel', payload: {} });

    // health:get is a real channel → route exists (it would 500 on the empty
    // stub, but it is NOT a 404), while an unknown channel has no route.
    expect(known.statusCode).not.toBe(404);
    expect(unknown.statusCode).toBe(404);

    await app.close();
  });

  it('rejects unauthorized requests but exempts /health when a token is set', async () => {
    const app = await createHttpServer({ services: stubServices, apiToken: 'secret-token' });

    const noBearer = await app.inject({ method: 'POST', url: '/rpc/providers:list', payload: {} });
    const wrongBearer = await app.inject({
      method: 'POST',
      url: '/rpc/providers:list',
      payload: {},
      headers: { authorization: 'Bearer nope' },
    });
    const health = await app.inject({ method: 'GET', url: '/health' });

    expect(noBearer.statusCode).toBe(401);
    expect(wrongBearer.statusCode).toBe(401);
    expect(health.statusCode).toBe(200);

    await app.close();
  });
});
