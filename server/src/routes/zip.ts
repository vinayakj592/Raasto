import fs from 'node:fs';
import { ZipArchive } from 'archiver';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.js';
import { ApiError } from '../lib/errors.js';
import { requireRaastoName } from '../lib/names.js';
import { requireAccess } from '../lib/claims.js';
import { contentDisposition } from '../lib/http-util.js';

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}

export function zipRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, blobs, toucher } = deps;

  // each hit can stream the whole raasto off disk; the global limit is too loose
  const zipLimited = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  app.get('/api/raastos/:name/groups/:groupId/zip', zipLimited, async (req, reply) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const { groupId } = req.params as { groupId: string };
    const items = store
      .listGroupItems(name, groupId)
      .filter((item) => item.type === 'file' || item.type === 'image');
    if (items.length === 0) {
      throw new ApiError(404, 'ITEM_NOT_FOUND', 'That group no longer exists.');
    }
    toucher.maybeTouch(name);

    // store mode: media doesn't compress, and streaming raw maximizes throughput
    const archive = new ZipArchive({ store: true });
    let finished = false;
    archive.on('end', () => {
      finished = true;
    });
    archive.on('warning', (err: Error) => req.log.warn({ err }, 'zip warning'));
    archive.on('error', (err: Error) => {
      req.log.error({ err }, 'zip failed');
      reply.raw.destroy();
    });
    req.raw.on('close', () => {
      if (!finished) archive.abort();
    });

    const used = new Set<string>();
    for (const item of items) {
      const entryName = uniqueName(item.name ?? item.id, used);
      const blobPath = blobs.blobPath(name, item.id);
      if (fs.existsSync(blobPath)) {
        archive.file(blobPath, { name: entryName });
      }
    }
    // finalize()'s promise rejects on abort — the 'error' listener above
    // already reports real failures, but an unhandled rejection kills the process
    archive.finalize().catch(() => {});

    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', contentDisposition('attachment', `raasto-${name}-files.zip`));
    reply.header('Cache-Control', 'no-store');
    return reply.send(archive);
  });
}
