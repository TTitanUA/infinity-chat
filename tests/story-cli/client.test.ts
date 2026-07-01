import { describe, expect, it, vi } from 'vitest';
import { createRpcClient, RpcError } from '../../packages/story-cli/src/client';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(frames: readonly string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('createRpcClient / rpc', () => {
  it('unwraps ok:true data and posts to the right URL', async () => {
    const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe('http://127.0.0.1:17010/rpc/health:get');
      expect(init?.method).toBe('POST');
      return jsonResponse(200, { ok: true, data: { overall: 'ok' } });
    });

    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const data = await client.rpc('health:get' as never);

    expect(data).toEqual({ overall: 'ok' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('sends no body for payload-less channels', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      expect(init?.body).toBeUndefined();
      expect((init?.headers as Record<string, string> | undefined)?.['Content-Type']).toBeUndefined();
      return jsonResponse(200, { ok: true, data: {} });
    });

    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.rpc('health:get' as never);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('throws RpcError on ok:false envelopes', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, { ok: false, error: { code: 'validation', message: 'Bad input' } }),
    );

    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await expect(client.rpc('health:get' as never)).rejects.toThrow(RpcError);
    await expect(client.rpc('health:get' as never)).rejects.toThrow('Bad input');
  });

  it('throws a clear error on 401', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(401, { message: 'nope' }));
    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await expect(client.rpc('health:get' as never)).rejects.toThrow(/авториз/iu);
  });

  it('throws a clear error on 404 unknown channel', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404, { message: 'Unknown channel' }));
    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await expect(client.rpc('not:a-channel' as never)).rejects.toThrow(/Неизвестный канал/u);
  });

  it('round-trips Cyrillic payloads intact', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { content: string };
      expect(body.content).toBe('Привет, мир!');
      return jsonResponse(200, { ok: true, data: { echoed: body.content } });
    });

    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const data = (await client.rpc('health:get' as never, { content: 'Привет, мир!' } as never)) as {
      echoed: string;
    };

    expect(data.echoed).toBe('Привет, мир!');
  });
});

describe('createRpcClient / rpcStream', () => {
  it('accumulates stream deltas and resolves with the final result', async () => {
    const frames = [
      'event: stream\ndata: {"n":1}\n\n',
      'event: stream\ndata: {"n":2}\n\n',
      'event: result\ndata: {"ok":true,"data":{"assistantMessage":{"id":"m1"}}}\n\n',
    ];
    const fetchImpl = vi.fn(async () => sseResponse(frames));

    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const deltas: unknown[] = [];
    const result = await client.rpcStream(
      'storyRuntime:sendTurn' as never,
      {} as never,
      (event) => deltas.push(event),
    );

    expect(deltas).toEqual([{ n: 1 }, { n: 2 }]);
    expect(result).toEqual({ assistantMessage: { id: 'm1' } });
  });

  it('preserves Cyrillic text across SSE frame boundaries', async () => {
    const frames = [
      'event: result\ndata: {"ok":true,"data":{"text":"Привет, мир! Как дела?"}}\n\n',
    ];
    const fetchImpl = vi.fn(async () => sseResponse(frames));

    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = (await client.rpcStream('storyRuntime:sendTurn' as never, {} as never)) as {
      text: string;
    };

    expect(result.text).toBe('Привет, мир! Как дела?');
  });

  it('throws when the stream ends without a result frame', async () => {
    const fetchImpl = vi.fn(async () => sseResponse(['event: stream\ndata: {"n":1}\n\n']));
    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await expect(client.rpcStream('storyRuntime:sendTurn' as never, {} as never)).rejects.toThrow(
      /без результата/u,
    );
  });

  it('throws RpcError when the result envelope is ok:false', async () => {
    const frames = [
      'event: result\ndata: {"ok":false,"error":{"code":"internal","message":"boom"}}\n\n',
    ];
    const fetchImpl = vi.fn(async () => sseResponse(frames));
    const client = createRpcClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await expect(client.rpcStream('storyRuntime:sendTurn' as never, {} as never)).rejects.toThrow(
      'boom',
    );
  });
});
