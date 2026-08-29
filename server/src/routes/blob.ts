import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { isInlineMime } from '@raasto/shared';
import type { AppDeps } from '../app.js';
import { ApiError } from '../lib/errors.js';
import { requireRaastoName } from '../lib/names.js';
import { requireAccess } from '../lib/claims.js';
import { contentDisposition, parseRange } from '../lib/http-util.js';
import { isTextMime } from '../lib/detect-type.js';

export function blobRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, blobs, toucher } = deps;

  /** Proxied favicon for link cards — served from our origin so viewer
   *  IPs never reach the linked site and the app CSP stays closed. */
  app.get('/api/raastos/:name/items/:id/icon', async (req, reply) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const { id } = req.params as { id: string };
    const item = store.getItem(name, id);
    if (!item || item.type !== 'link' || !item.meta.iconMime) {
      throw new ApiError(404, 'ITEM_NOT_FOUND', 'No icon for that item.');
    }
    let data: Buffer;
    try {
      data = await fsp.readFile(blobs.iconPath(name, id));
    } catch {
      throw new ApiError(404, 'ITEM_NOT_FOUND', 'No icon for that item.');
    }
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('Content-Security-Policy', "sandbox; default-src 'none'");
    reply.header('Cache-Control', 'private, max-age=86400');
    reply.header('Content-Type', item.meta.iconMime);
    return reply.send(data);
  });

  app.get('/api/raastos/:name/items/:id/blob', async (req, reply) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const { id } = req.params as { id: string };
    const item = store.getItem(name, id);
    if (!item || (item.type !== 'file' && item.type !== 'image')) {
      throw new ApiError(404, 'ITEM_NOT_FOUND', 'That file no longer exists.');
    }
    const filePath = blobs.blobPath(name, id);
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(filePath);
    } catch {
      throw new ApiError(404, 'ITEM_NOT_FOUND', 'That file no longer exists.');
    }
    toucher.maybeTouch(name);

    const mime = item.mime ?? 'application/octet-stream';
    const servedMime = isTextMime(mime) ? 'text/plain; charset=utf-8' : mime;
    const mimeTrusted = (item.meta as { mimeTrusted?: boolean }).mimeTrusted === true;
    const inlineOk =
      mimeTrusted && isInlineMime(isTextMime(mime) ? 'text/plain' : mime);
    const forceDownload = (req.query as { download?: string }).download === '1';
    const filename = item.name ?? id;

    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('Cache-Control', 'private, max-age=3600');
    reply.header('Accept-Ranges', 'bytes');
    // `sandbox` puts a navigated-to blob in an opaque origin so uploaded
    // content can never script against the app origin. PDFs are exempt:
    // browser PDF viewers refuse to render inside a sandboxed response, and a
    // PDF cannot script the origin anyway.
    if (mime === 'application/pdf') {
      reply.header('Content-Security-Policy', "default-src 'none'");
    } else {
      reply.header('Content-Security-Policy', "sandbox; default-src 'none'");
    }
    reply.header('Content-Type', servedMime);
    reply.header(
      'Content-Disposition',
      contentDisposition(forceDownload || !inlineOk ? 'attachment' : 'inline', filename),
    );

    const range = parseRange(req.headers.range, stat.size);
    if (range === 'invalid') {
      reply.header('Content-Range', `bytes */${stat.size}`);
      return reply.status(416).send();
    }
    if (range) {
      reply.status(206);
      reply.header('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
      reply.header('Content-Length', range.end - range.start + 1);
      return reply.send(fs.createReadStream(filePath, { start: range.start, end: range.end }));
    }
    reply.header('Content-Length', stat.size);
    return reply.send(fs.createReadStream(filePath));
  });
}
