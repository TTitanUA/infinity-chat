import type { IpcChannel, IpcEnvelope, IpcRequest, IpcResponse } from '@infinity/shared/ipc';

export type FetchLike = typeof globalThis.fetch;

/**
 * Mirrors `packages/server/src/http/streaming-channels.ts` (`STREAMING_CHANNELS`).
 * Duplicated here rather than imported: pulling in `@infinity/server` for one
 * constant would drag its DB/Qdrant/Fastify dependencies into the CLI, which the
 * package is deliberately kept free of. Used by the `rpc` escape-hatch command to
 * pick `rpc` vs `rpcStream` automatically.
 */
export const STREAMING_CHANNELS: ReadonlySet<string> = new Set([
  'chatRuntime:sendMessage',
  'chatRuntime:rollbackToMessage',
  'chatRuntime:regenerateAssistantMessage',
  'storyRuntime:sendTurn',
  'storyRuntime:rollbackToMessage',
  'storyRuntime:regenerateAssistantMessage',
]);

export function isStreamingChannel(channel: string): boolean {
  return STREAMING_CHANNELS.has(channel);
}

export type RpcClientConfig = {
  readonly baseUrl?: string;
  readonly token?: string;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
};

/** Turns on a local model are slow — default to a generous 5-minute budget. */
const DEFAULT_TIMEOUT_MS = 300000;
const DEFAULT_BASE_URL = 'http://127.0.0.1:17010';

/** Raised when the server answers with `{ ok: false }`. Carries the structured error. */
export class RpcError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

export type RpcClient = {
  rpc<C extends IpcChannel>(channel: C, payload?: IpcRequest<C>): Promise<IpcResponse<C>>;
  rpcStream<C extends IpcChannel>(
    channel: C,
    payload: IpcRequest<C>,
    onDelta?: (event: unknown) => void,
  ): Promise<IpcResponse<C>>;
};

function buildHeaders(token: string | undefined, hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {};

  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  if (token !== undefined && token !== '') {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}

function parseSseFrame(frame: string): { event: string; data: string } {
  let event = 'message';
  const dataLines: string[] = [];

  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).replace(/^ /u, ''));
    }
  }

  return { event, data: dataLines.join('\n') };
}

function describeAbortError(error: unknown, timeoutMs: number): string | null {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return `Запрос превысил тайм-аут ${timeoutMs} мс.`;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return `Запрос отменён (тайм-аут ${timeoutMs} мс).`;
  }
  return null;
}

/**
 * Node-side twin of `packages/web/src/app/transport/http-client.ts`, built for the
 * headless CLI: same envelope handling + SSE frame parsing, but with an injectable
 * `fetch` (for tests) and a configurable timeout (local-model turns are slow).
 */
export function createRpcClient(config: RpcClientConfig = {}): RpcClient {
  const baseUrl = (config.baseUrl ?? process.env.INFINITY_RPC_URL ?? DEFAULT_BASE_URL).replace(
    /\/+$/u,
    '',
  );
  const token = config.token ?? process.env.INFINITY_API_TOKEN;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  function urlFor(channel: IpcChannel): string {
    return `${baseUrl}/rpc/${channel}`;
  }

  async function rpc<C extends IpcChannel>(
    channel: C,
    payload?: IpcRequest<C>,
  ): Promise<IpcResponse<C>> {
    const hasBody = payload !== undefined;

    const init: RequestInit = {
      method: 'POST',
      headers: buildHeaders(token, hasBody),
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (hasBody) {
      init.body = JSON.stringify(payload);
    }

    let response: Response;
    try {
      response = await fetchImpl(urlFor(channel), init);
    } catch (error) {
      const abortMessage = describeAbortError(error, timeoutMs);
      throw new RpcError('unavailable', abortMessage ?? `Не удалось связаться с сервером (${baseUrl}).`);
    }

    if (response.status === 401) {
      throw new RpcError('unavailable', 'Требуется авторизация (неверный токен API).');
    }

    if (response.status === 404) {
      throw new RpcError('not_found', `Неизвестный канал: ${channel}.`);
    }

    const envelope = (await response.json()) as IpcEnvelope<IpcResponse<C>>;

    if (!envelope.ok) {
      throw new RpcError(envelope.error.code, envelope.error.message);
    }

    return envelope.data;
  }

  async function rpcStream<C extends IpcChannel>(
    channel: C,
    payload: IpcRequest<C>,
    onDelta?: (event: unknown) => void,
  ): Promise<IpcResponse<C>> {
    let response: Response;
    try {
      response = await fetchImpl(urlFor(channel), {
        method: 'POST',
        headers: buildHeaders(token, true),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const abortMessage = describeAbortError(error, timeoutMs);
      throw new RpcError('unavailable', abortMessage ?? `Не удалось связаться с сервером (${baseUrl}).`);
    }

    if (response.status === 401) {
      throw new RpcError('unavailable', 'Требуется авторизация (неверный токен API).');
    }

    if (response.status === 404) {
      throw new RpcError('not_found', `Неизвестный канал: ${channel}.`);
    }

    if (response.body === null) {
      throw new RpcError('unavailable', 'Сервер не вернул поток событий.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result: IpcEnvelope<IpcResponse<C>> | undefined;

    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const { event, data } = parseSseFrame(frame);
        if (event === 'stream') {
          onDelta?.(JSON.parse(data));
        } else if (event === 'result') {
          result = JSON.parse(data) as IpcEnvelope<IpcResponse<C>>;
        }

        boundary = buffer.indexOf('\n\n');
      }
    }

    if (result === undefined) {
      throw new RpcError('unavailable', 'Поток событий завершился без результата.');
    }

    if (!result.ok) {
      throw new RpcError(result.error.code, result.error.message);
    }

    return result.data;
  }

  return { rpc, rpcStream };
}
