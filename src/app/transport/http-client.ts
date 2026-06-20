import {
  InfinityApiError,
  type IpcChannel,
  type IpcEnvelope,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';

export type HttpInvokeConfig = {
  readonly baseUrl: string;
  readonly token?: string | undefined;
};

export type UploadFilesInput = {
  readonly projectId: string;
  readonly sessionId: string | null;
  readonly files: readonly File[];
};

export type HttpInvoker = {
  invokeDomain<C extends IpcChannel>(channel: C, payload?: IpcRequest<C>): Promise<IpcResponse<C>>;
  invokeStreaming<C extends IpcChannel>(
    channel: C,
    payload: IpcRequest<C>,
    onStream: (event: unknown) => void,
  ): Promise<IpcResponse<C>>;
  uploadFiles(input: UploadFilesInput): Promise<IpcResponse<'files:selectAndRegister'>>;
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

function transportError(message: string): InfinityApiError {
  return new InfinityApiError({ code: 'unavailable', message });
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

/**
 * Browser-side transport mirroring the Electron `invokeDomain`/stream contract.
 * Non-streaming channels POST JSON and unwrap the `IpcEnvelope`. Streaming
 * channels POST and read an SSE body (`event: stream` deltas → `onStream`, final
 * `event: result` → resolved value). For payload-less channels NO body is sent
 * (the server's Zod schemas expect `undefined`, not `null`).
 */
export function createHttpInvoker(config: HttpInvokeConfig): HttpInvoker {
  const base = config.baseUrl.replace(/\/+$/u, '');

  function urlFor(channel: IpcChannel): string {
    return `${base}/rpc/${channel}`;
  }

  async function invokeDomain<C extends IpcChannel>(
    channel: C,
    payload?: IpcRequest<C>,
  ): Promise<IpcResponse<C>> {
    const hasBody = payload !== undefined;

    const init: RequestInit = {
      method: 'POST',
      headers: buildHeaders(config.token, hasBody),
    };
    if (hasBody) {
      init.body = JSON.stringify(payload);
    }

    let response: Response;
    try {
      response = await fetch(urlFor(channel), init);
    } catch {
      throw transportError('Не удалось связаться с сервером.');
    }

    if (response.status === 401) {
      throw transportError('Требуется авторизация (неверный токен API).');
    }

    if (response.status === 404) {
      throw transportError(`Неизвестный канал: ${channel}.`);
    }

    const envelope = (await response.json()) as IpcEnvelope<IpcResponse<C>>;

    if (!envelope.ok) {
      throw new InfinityApiError(envelope.error);
    }

    return envelope.data;
  }

  async function invokeStreaming<C extends IpcChannel>(
    channel: C,
    payload: IpcRequest<C>,
    onStream: (event: unknown) => void,
  ): Promise<IpcResponse<C>> {
    let response: Response;
    try {
      response = await fetch(urlFor(channel), {
        method: 'POST',
        headers: buildHeaders(config.token, true),
        body: JSON.stringify(payload),
      });
    } catch {
      throw transportError('Не удалось связаться с сервером.');
    }

    if (response.status === 401) {
      throw transportError('Требуется авторизация (неверный токен API).');
    }

    if (response.body === null) {
      throw transportError('Сервер не вернул поток событий.');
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
          onStream(JSON.parse(data));
        } else if (event === 'result') {
          result = JSON.parse(data) as IpcEnvelope<IpcResponse<C>>;
        }

        boundary = buffer.indexOf('\n\n');
      }
    }

    if (result === undefined) {
      throw transportError('Поток событий завершился без результата.');
    }

    if (!result.ok) {
      throw new InfinityApiError(result.error);
    }

    return result.data;
  }

  async function uploadFiles(input: UploadFilesInput): Promise<IpcResponse<'files:selectAndRegister'>> {
    const form = new FormData();
    form.append('projectId', input.projectId);
    if (input.sessionId !== null) {
      form.append('sessionId', input.sessionId);
    }
    for (const file of input.files) {
      form.append('files', file, file.name);
    }

    const headers: Record<string, string> = {};
    if (config.token !== undefined && config.token !== '') {
      headers.Authorization = `Bearer ${config.token}`;
    }

    let response: Response;
    try {
      // No Content-Type header: the browser sets the multipart boundary itself.
      response = await fetch(`${base}/files/upload`, { method: 'POST', headers, body: form });
    } catch {
      throw transportError('Не удалось связаться с сервером.');
    }

    if (response.status === 401) {
      throw transportError('Требуется авторизация (неверный токен API).');
    }

    const envelope = (await response.json()) as IpcEnvelope<IpcResponse<'files:selectAndRegister'>>;

    if (!envelope.ok) {
      throw new InfinityApiError(envelope.error);
    }

    return envelope.data;
  }

  return { invokeDomain, invokeStreaming, uploadFiles };
}
