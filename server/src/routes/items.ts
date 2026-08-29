import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { nanoid } from 'nanoid';
import { detectLink, linkHost } from '@raasto/shared';
import type { CreateInlineItemRequest, ItemMeta, UpdateItemRequest } from '@raasto/shared';
import type { AppDeps } from '../app.js';
import { ApiError } from '../lib/errors.js';
import { requireRaastoName } from '../lib/names.js';
import { requireAccess } from '../lib/claims.js';
import { classify, detectMime, isTextMime } from '../lib/detect-type.js';
import { fetchLinkMeta } from '../lib/linkmeta.js';
import { textSnippet, zipEntryCount } from '../lib/enrich-file.js';

const GROUP_ID_REGEX = /^[A-Za-z0-9_-]{4,32}$/;

function cleanName(raw: string | undefined | null): string | null {
  if (!raw) return null;
  // eslint-disable-next-line no-control-regex
  const name = path.basename(raw).replace(/[\x00-\x1f]/g, '').trim().slice(0, 200);
  return name || null;
}

interface InlineInput {
  type: 'text' | 'link';
  content: string;
  name: string | null;
  meta: ItemMeta;
}

function parseInlineBody(body: unknown, maxTextLength: number): InlineInput {
  if (typeof body !== 'object' || body === null) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Expected a JSON body.');
  }
  const { content, name } = body as CreateInlineItemRequest;
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new ApiError(400, 'INVALID_REQUEST', 'content must be a non-empty string.');
  }
  if (content.length > maxTextLength) {
    throw new ApiError(
      413,
      'TEXT_TOO_LONG',
      `Text is too long (max ${maxTextLength.toLocaleString()} characters).`,
    );
  }
  // The server is the authority on text-vs-link: a lone URL is a link, no
  // matter what the client claimed, and vice versa.
  const url = detectLink(content);
  if (url) {
    return { type: 'link', content: url, name: cleanName(name), meta: { host: linkHost(url) ?? undefined } };
  }
  return { type: 'text', content, name: cleanName(name), meta: {} };
}

export function itemRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, blobs, hub, config } = deps;
  const caps = { maxTotalBytes: config.maxRaastoTotalBytes, maxItems: config.maxItemsPerRaasto };

  // Each preview costs up to two outbound requests to a host the user chose.
  // Past this many in flight, new links simply keep their plain host card —
  // better a missing favicon than a pile of held sockets.
  const MAX_ENRICH_IN_FLIGHT = 4;
  let enriching = 0;

  /** Fire-and-forget: fetch title + favicon for a link, then let SSE
   *  deliver the enriched card. Failures leave the plain host card. */
  function enrichLink(name: string, itemId: string, url: string): void {
    if (!config.linkPreviews || enriching >= MAX_ENRICH_IN_FLIGHT) return;
    enriching += 1;
    void (async () => {
      const meta = await fetchLinkMeta(url);
      const patch: { title?: string; iconMime?: string } = {};
      if (meta.title) patch.title = meta.title;
      if (meta.icon) {
        await blobs.writeIcon(name, itemId, meta.icon.data);
        patch.iconMime = meta.icon.mime;
      }
      if (!patch.title && !patch.iconMime) return;
      const updated = store.mergeItemMeta(name, itemId, patch, Date.now());
      if (updated) {
        hub.publish(name, 'item:updated', { item: updated.item, seq: updated.seq }, updated.seq);
      }
    })()
      .catch((err) => app.log.warn({ err, url }, 'link preview failed'))
      .finally(() => {
        enriching -= 1;
      });
  }

  function assertItemCapacity(name: string): void {
    if (store.countItems(name) >= config.maxItemsPerRaasto) {
      throw new ApiError(
        409,
        'ITEM_LIMIT_REACHED',
        `This raasto already holds ${config.maxItemsPerRaasto} items. Delete something first.`,
      );
    }
  }

  async function handleFileUpload(req: FastifyRequest, name: string) {
    const raasto = store.getRaasto(name);
    if (raasto && raasto.totalBytes >= config.maxRaastoTotalBytes) {
      throw new ApiError(413, 'RAASTO_QUOTA_EXCEEDED', 'This raasto is out of space. Delete something first.');
    }
    assertItemCapacity(name);

    const part = await req.file();
    if (!part) {
      throw new ApiError(400, 'NO_FILE', 'No file found in the upload.');
    }
    const fields = part.fields as Record<string, { value?: unknown } | undefined>;
    const rawGroupId = fields.groupId?.value;
    const groupId =
      typeof rawGroupId === 'string' && GROUP_ID_REGEX.test(rawGroupId) ? rawGroupId : null;
    const rawClientMime = fields.clientMime?.value;
    const clientMime = typeof rawClientMime === 'string' ? rawClientMime : (part.mimetype || null);

    const tmpPath = blobs.newTmpPath();
    try {
      await pipeline(part.file, fs.createWriteStream(tmpPath));
      if (part.file.truncated) {
        throw new ApiError(
          413,
          'FILE_TOO_LARGE',
          `File exceeds the ${Math.round(config.maxFileSizeBytes / (1024 * 1024))} MB limit.`,
        );
      }
      const size = (await fsp.stat(tmpPath)).size;
      const current = store.getRaasto(name);
      if ((current?.totalBytes ?? 0) + size > config.maxRaastoTotalBytes) {
        throw new ApiError(413, 'RAASTO_QUOTA_EXCEEDED', 'This raasto is out of space. Delete something first.');
      }

      const filename = cleanName(part.filename);
      const detected = await detectMime(tmpPath, filename, clientMime);
      const type = classify(detected.mime);
      const meta: ItemMeta & { mimeTrusted?: boolean } = { mimeTrusted: detected.trusted };
      if (type === 'file' && isTextMime(detected.mime) && size <= 512 * 1024) {
        const snippet = await textSnippet(tmpPath);
        if (snippet) meta.snippet = snippet;
      }
      if (type === 'file' && detected.mime === 'application/zip') {
        const entries = await zipEntryCount(tmpPath);
        if (entries !== null) meta.entries = entries;
      }
      if (type === 'image') {
        try {
          const { imageSizeFromFile } = await import('image-size/fromFile');
          const dims = await imageSizeFromFile(tmpPath);
          if (dims.width && dims.height) {
            meta.width = dims.width;
            meta.height = dims.height;
          }
        } catch {
          // dimensions are a nice-to-have
        }
      }

      const itemId = nanoid(12);
      await blobs.finalize(tmpPath, name, itemId);
      try {
        // caps are re-checked inside the transaction: the reads above are
        // stale by now if uploads raced, and only this check is authoritative
        const { item, seq } = store.createFileItem(
          name,
          { id: itemId, type, groupId, name: filename, mime: detected.mime, size, meta },
          Date.now(),
          caps,
        );
        hub.publish(name, 'item:added', { item, seq }, seq);
        return { item, seq };
      } catch (err) {
        await blobs.deleteItemBlob(name, itemId);
        throw err;
      }
    } catch (err) {
      await blobs.removeTmp(tmpPath);
      throw err;
    }
  }

  app.post(
    '/api/raastos/:name/items',
    { config: { rateLimit: { max: config.uploadRateLimitMax, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const name = requireRaastoName(req);
    requireAccess(req, store, name);
      if (req.isMultipart()) {
        const created = await handleFileUpload(req, name);
        return reply.status(201).send(created);
      }
      assertItemCapacity(name);
      const input = parseInlineBody(req.body, config.maxTextLength);
      const { item, seq } = store.createInlineItem(name, input, Date.now(), caps);
      hub.publish(name, 'item:added', { item, seq }, seq);
      if (item.type === 'link' && item.content) enrichLink(name, item.id, item.content);
      return reply.status(201).send({ item, seq });
    },
  );

  app.patch('/api/raastos/:name/items/:id', async (req) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const { id } = req.params as { id: string };
    const existing = store.getItem(name, id);
    if (!existing) throw new ApiError(404, 'ITEM_NOT_FOUND', 'That item no longer exists.');
    if (existing.type !== 'text' && existing.type !== 'link') {
      throw new ApiError(409, 'ITEM_NOT_EDITABLE', 'Only text and link items can be edited.');
    }
    const body = req.body as UpdateItemRequest;
    const input = parseInlineBody(body, config.maxTextLength);
    const updated = store.updateInlineItem(
      name,
      id,
      {
        type: input.type,
        content: input.content,
        name: body.name === undefined ? undefined : input.name,
        meta: input.meta,
      },
      Date.now(),
    );
    if (!updated) throw new ApiError(404, 'ITEM_NOT_FOUND', 'That item no longer exists.');
    hub.publish(name, 'item:updated', { item: updated.item, seq: updated.seq }, updated.seq);
    // the URL may have changed: stale icon goes, fresh metadata comes
    if (updated.item.type === 'link' && updated.item.content) {
      void blobs.deleteItemBlob(name, id).catch(() => undefined);
      enrichLink(name, id, updated.item.content);
    }
    return updated;
  });

  app.delete('/api/raastos/:name/items/:id', async (req) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const { id } = req.params as { id: string };
    const deleted = store.deleteItem(name, id, Date.now());
    if (!deleted) throw new ApiError(404, 'ITEM_NOT_FOUND', 'That item no longer exists.');
    await blobs.deleteItemBlob(name, id);
    hub.publish(name, 'item:deleted', { id, seq: deleted.seq }, deleted.seq);
    return { ok: true, seq: deleted.seq };
  });

  app.delete('/api/raastos/:name/items', async (req) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const cleared = store.clearItems(name, Date.now());
    if (cleared) {
      await blobs.deleteRaastoDir(name);
      hub.publish(name, 'raasto:cleared', { seq: cleared.seq }, cleared.seq);
    }
    return { ok: true, seq: cleared?.seq ?? 0 };
  });
}
