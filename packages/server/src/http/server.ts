import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import type { BackendServices } from '@main/services';
import { registerRpcRoutes, registerUploadRoute, type RpcRouteOptions } from './adapter';

const defaultBodyLimit = 64 * 1024 * 1024;
const defaultUploadFileLimit = 64 * 1024 * 1024;
const healthRoute = '/health';

export type CreateHttpServerOptions = {
  readonly services: BackendServices;
  /** When set, every request except `/health` must carry `Authorization: Bearer <token>`. */
  readonly apiToken?: string | undefined;
  /** Allowed CORS origins. Empty/omitted reflects the request origin (dev convenience). */
  readonly corsOrigins?: readonly string[] | undefined;
  readonly bodyLimit?: number | undefined;
  readonly handlerAdapters?: RpcRouteOptions['handlerAdapters'];
};

function extractBearerToken(header: string | undefined): string | undefined {
  if (header === undefined || !header.startsWith('Bearer ')) {
    return undefined;
  }

  return header.slice('Bearer '.length);
}

export async function createHttpServer(
  options: CreateHttpServerOptions,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: options.bodyLimit ?? defaultBodyLimit,
  });

  const corsOrigins = options.corsOrigins;
  await app.register(cors, {
    origin: corsOrigins !== undefined && corsOrigins.length > 0 ? [...corsOrigins] : true,
    credentials: false,
  });

  await app.register(multipart, {
    limits: { fileSize: defaultUploadFileLimit, files: 20 },
  });

  const apiToken = options.apiToken;
  if (apiToken !== undefined && apiToken !== '') {
    app.addHook('onRequest', async (request, reply) => {
      if (request.url === healthRoute || request.method === 'OPTIONS') {
        return;
      }

      if (extractBearerToken(request.headers.authorization) !== apiToken) {
        await reply.code(401).send({ message: 'Invalid or missing API token.' });
      }
    });
  }

  app.get(healthRoute, async () => ({ ok: true }));

  registerRpcRoutes(app, options.services, {
    ...(options.handlerAdapters ? { handlerAdapters: options.handlerAdapters } : {}),
  });
  registerUploadRoute(app, options.services);

  return app;
}
