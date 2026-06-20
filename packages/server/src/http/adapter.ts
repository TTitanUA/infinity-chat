import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import {
  createHandlers,
  executeChannel,
  type DomainHandlerMap,
  type IpcEventLike,
  type IpcHandlerAdapters,
} from '@main/ipc/register-ipc-handlers';
import { toUserFacingError } from '@main/ipc/error-mapping';
import type { BackendServices } from '@main/services';
import type { UploadedFileContent } from '@main/services/files-service';
import { isIpcChannel } from '@shared/ipc';
import { isStreamingChannel } from './streaming-channels';

export type RpcRouteOptions = {
  readonly handlerAdapters?: IpcHandlerAdapters;
};

function writeSseFrame(raw: ServerResponse, eventName: 'stream' | 'result', data: unknown): void {
  raw.write(`event: ${eventName}\n`);
  raw.write(`data: ${JSON.stringify(data)}\n\n`);
}

/**
 * Register a single `POST /rpc/:channel` route that dispatches to the exact same
 * domain handler map + per-channel executor (validation, journaling, error
 * mapping) as the Electron IPC transport.
 *
 * A single parameterised route is used because channel names contain `:` (e.g.
 * `setup:complete`), which Fastify's router treats as a path-param delimiter in
 * route *definitions* — but not in incoming URL values, so `:channel` captures
 * the whole `domain:method` segment.
 *
 * Streaming channels respond with SSE (`event: stream` deltas + a final
 * `event: result` envelope); everything else returns the `IpcEnvelope` as JSON
 * (HTTP 200 — `ok` is in-band).
 */
export function registerRpcRoutes(
  app: FastifyInstance,
  services: BackendServices,
  options: RpcRouteOptions = {},
): void {
  const handlers: DomainHandlerMap = createHandlers(services, options.handlerAdapters ?? {});

  app.post<{ Params: { channel: string } }>('/rpc/:channel', async (request, reply) => {
    const { channel } = request.params;

    if (!isIpcChannel(channel)) {
      return reply.code(404).send({ message: `Unknown channel: ${channel}` });
    }

    if (isStreamingChannel(channel)) {
      reply.hijack();
      const raw = reply.raw;
      const origin = request.headers.origin;

      raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        ...(origin === undefined ? {} : { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }),
      });

      const event: IpcEventLike = {
        sender: {
          send: (_streamChannel, payload) => {
            writeSseFrame(raw, 'stream', payload);
          },
        },
      };

      const envelope = await executeChannel(services, handlers, channel, request.body, event);
      writeSseFrame(raw, 'result', envelope);
      raw.end();

      return undefined;
    }

    const envelope = await executeChannel(services, handlers, channel, request.body, {});

    return reply.send(envelope);
  });
}

/**
 * Multipart upload route — the browser replacement for the Electron native file
 * dialog. Accepts `projectId`/`sessionId` fields + one or more `files`, streams
 * each into the file service (which stores to the file-vault and enqueues
 * ingestion), and returns the same `{ cancelled, files, rejected }` envelope as
 * the `files:selectAndRegister` channel. Requires `@fastify/multipart`.
 */
export function registerUploadRoute(app: FastifyInstance, services: BackendServices): void {
  app.post('/files/upload', async (request, reply) => {
    let projectId: string | undefined;
    let sessionId: string | null = null;
    const files: UploadedFileContent[] = [];

    try {
      for await (const part of request.parts()) {
        if (part.type === 'file') {
          const buffer = await part.toBuffer();
          files.push({
            originalName: part.filename,
            bytes: new Uint8Array(buffer),
            ...(part.mimetype ? { mimeType: part.mimetype } : {}),
          });
        } else if (part.fieldname === 'projectId') {
          projectId = String(part.value);
        } else if (part.fieldname === 'sessionId') {
          const value = String(part.value);
          sessionId = value === '' ? null : value;
        }
      }

      if (projectId === undefined) {
        return reply
          .code(400)
          .send({ ok: false, error: toUserFacingError(new Error('projectId is required.')) });
      }

      const data = await services.files.registerUploadedFiles({ projectId, sessionId, files });

      return reply.send({ ok: true, data });
    } catch (error) {
      return reply.send({ ok: false, error: toUserFacingError(error) });
    }
  });
}
