import type Database from 'better-sqlite3';
import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { ApiErrorBody } from '@raasto/shared';
import type { Config } from './config.js';
import { openDb } from './db.js';
import { Store, StoreLimitError } from './store.js';
import { ApiError } from './lib/errors.js';
import { BlobStore } from './lib/blobs.js';
import { SseHub } from './lib/sse-hub.js';
import { ActivityToucher } from './lib/touch.js';
import { healthRoutes } from './routes/health.js';
import { raastoRoutes } from './routes/raastos.js';
import { claimRoutes } from './routes/claims.js';
import { itemRoutes } from './routes/items.js';
import { blobRoutes } from './routes/blob.js';
import { zipRoutes } from './routes/zip.js';
import { eventRoutes } from './routes/events.js';
import { signalRoutes } from './routes/signal.js';

export interface AppDeps {
  config: Config;
  db: Database.Database;
  store: Store;
  hub: SseHub;
  blobs: BlobStore;
  toucher: ActivityToucher;
}

export function createDeps(config: Config): AppDeps {
  const db = openDb(config.dataDir);
  const store = new Store(db);
  return {
    config,
    db,
    store,
    hub: new SseHub(),
    blobs: new BlobStore(config.dataDir),
    toucher: new ActivityToucher(store),
  };
}

function errorBody(code: ApiErrorBody['error']['code'], message: string): ApiErrorBody {
  return { error: { code, message } };
}

export async function buildApp(
  deps: AppDeps,
  opts: { logger?: boolean } = {},
): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    bodyLimit: config.maxTextLength * 4 + 64 * 1024,
  });

  // Helmet's defaults assume TLS: `upgrade-insecure-requests` rewrites every
  // asset request to https:// and HSTS pins the origin. Behind the reverse
  // proxy that is exactly right. Served directly over http:// — a LAN box, a
  // phone testing against a dev machine — the browser upgrades /assets/*.js
  // to a port with no TLS, every subresource fails, and the page renders
  // blank with no console clue. ALLOW_PLAIN_HTTP drops both.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        ...(config.allowPlainHttp ? { 'upgrade-insecure-requests': null } : {}),
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'blob:', 'data:'],
        'media-src': ["'self'", 'blob:'],
        'connect-src': ["'self'"],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'base-uri': ["'none'"],
        'form-action': ["'self'"],
      },
    },
    strictTransportSecurity: config.allowPlainHttp ? false : undefined,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: '1 minute',
  });

  await app.register(multipart, {
    limits: {
      fileSize: config.maxFileSizeBytes,
      files: 1,
      fields: 10,
      fieldSize: 4 * 1024,
    },
  });

  healthRoutes(app);
  raastoRoutes(app, deps);
  claimRoutes(app, deps);
  itemRoutes(app, deps);
  blobRoutes(app, deps);
  zipRoutes(app, deps);
  eventRoutes(app, deps);
  signalRoutes(app, deps);

  if (config.clientDistDir) {
    await app.register(fastifyStatic, {
      root: config.clientDistDir,
      wildcard: false,
      setHeaders: (res: unknown, filePath: string) => {
        const value = filePath.includes('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache';
        const r = res as {
          setHeader?: (name: string, v: string) => void;
          header?: (name: string, v: string) => unknown;
        };
        if (typeof r.setHeader === 'function') r.setHeader('Cache-Control', value);
        else r.header?.('Cache-Control', value);
      },
    });
  }

  app.setErrorHandler((error: unknown, req, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send(errorBody(error.code, error.message));
    }
    if (error instanceof StoreLimitError) {
      // thrown inside the create transactions when concurrent requests race
      // past the route-level checks
      return error.code === 'RAASTO_QUOTA_EXCEEDED'
        ? reply
            .status(413)
            .send(errorBody('RAASTO_QUOTA_EXCEEDED', 'This raasto is out of space. Delete something first.'))
        : reply
            .status(409)
            .send(
              errorBody(
                'ITEM_LIMIT_REACHED',
                `This raasto already holds ${config.maxItemsPerRaasto} items. Delete something first.`,
              ),
            );
    }
    const err = error as Error & { statusCode?: number; code?: string; validation?: unknown };
    const code = err.code;
    if (code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply
        .status(413)
        .send(
          errorBody(
            'FILE_TOO_LARGE',
            `File exceeds the ${Math.round(config.maxFileSizeBytes / (1024 * 1024))} MB limit.`,
          ),
        );
    }
    if (err.statusCode === 429) {
      return reply
        .status(429)
        .send(errorBody('RATE_LIMITED', 'Too many requests — wait a moment and try again.'));
    }
    if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply
        .status(413)
        .send(
          errorBody(
            'TEXT_TOO_LONG',
            `Text is too long (max ${config.maxTextLength.toLocaleString()} characters).`,
          ),
        );
    }
    if (err.validation || code?.startsWith('FST_ERR_CTP')) {
      return reply.status(400).send(errorBody('INVALID_REQUEST', 'That request could not be understood.'));
    }
    // a 4xx a plugin raised is the client's fault; don't dress it up as a 500
    if (typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500) {
      return reply
        .status(err.statusCode)
        .send(errorBody('INVALID_REQUEST', 'That request could not be understood.'));
    }
    if (code === 'ENOSPC') {
      req.log.error({ err }, 'storage full');
      return reply
        .status(507)
        .send(errorBody('STORAGE_FULL', 'The server is out of storage space.'));
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send(errorBody('INTERNAL', 'Something went wrong on the server.'));
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || !config.clientDistDir || req.method !== 'GET') {
      return reply.status(404).send(errorBody('NOT_FOUND', 'Not found.'));
    }
    // SPA fallback: /:name routes are handled client-side
    return reply.sendFile('index.html');
  });

  return app;
}
