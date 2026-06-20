import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import {
  createHandlers,
  executeChannel,
  type DomainHandlerMap,
  type IpcEventLike,
  type IpcHandlerAdapters,
} from '@main/ipc/register-ipc-handlers';
import type { BackendServices } from '@main/services';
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
