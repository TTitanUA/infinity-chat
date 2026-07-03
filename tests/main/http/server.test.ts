import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createSseChannelWriter } from '@main/http/adapter';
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

// Мок ServerResponse: до обрыва пишет в буфер, после — кидает, как настоящий сокет. Позволяет
// проверить контракт createSseChannelWriter без реального HTTP-соединения.
function createMockResponse(): {
  readonly raw: ServerResponse;
  readonly frames: string[];
  readonly disconnect: () => void;
  readonly endedCount: () => number;
} {
  const emitter = new EventEmitter();
  const frames: string[] = [];
  let destroyed = false;
  let ended = 0;

  const raw = Object.assign(emitter, {
    get destroyed() {
      return destroyed;
    },
    writableEnded: false,
    write(chunk: string) {
      if (destroyed) {
        throw new Error('write after destroy');
      }

      frames.push(chunk);
      return true;
    },
    end() {
      if (destroyed) {
        throw new Error('end after destroy');
      }

      ended += 1;
    },
  }) as unknown as ServerResponse;

  return {
    raw,
    frames,
    disconnect: () => {
      destroyed = true;
      emitter.emit('close');
    },
    endedCount: () => ended,
  };
}

describe('createSseChannelWriter (обрыв клиента не убивает ход — Ф8, task_e28d2126)', () => {
  it('пишет stream/result-кадры и закрывает соединение на живом сокете', () => {
    const mock = createMockResponse();
    const writer = createSseChannelWriter(mock.raw);

    writer.writeStream({ type: 'progress' });
    writer.writeResult({ ok: true });
    writer.end();

    expect(mock.frames.join('')).toContain('event: stream');
    expect(mock.frames.join('')).toContain('event: result');
    expect(mock.endedCount()).toBe(1);
  });

  it('после обрыва все записи и end — тихие no-op, исключений наружу нет', () => {
    const mock = createMockResponse();
    const writer = createSseChannelWriter(mock.raw);

    writer.writeStream({ type: 'started' });
    mock.disconnect();

    // Эмуляция продолжающегося хода: emit-колбэки и финализация не должны кинуть.
    expect(() => {
      writer.writeStream({ type: 'progress' });
      writer.writeResult({ ok: true });
      writer.end();
    }).not.toThrow();

    // Записались только кадры ДО обрыва.
    expect(mock.frames.join('')).toContain('started');
    expect(mock.frames.join('')).not.toContain('"ok":true');
    expect(mock.endedCount()).toBe(0);
  });

  it('переживает сокет, умерший между проверкой и записью (write кидает без события close)', () => {
    const mock = createMockResponse();
    const writer = createSseChannelWriter(mock.raw);
    // Смерть без 'close'-события и без выставления destroyed заранее не воспроизвести на моке с
    // геттером — эмулируем гонку заменой write на кидающий.
    (mock.raw as unknown as { write: () => never }).write = () => {
      throw new Error('socket hang up');
    };

    expect(() => {
      writer.writeStream({ type: 'progress' });
      writer.writeStream({ type: 'progress-2' });
    }).not.toThrow();
  });
});
