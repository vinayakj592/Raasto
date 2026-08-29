import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { destroyTestApp, makeTestApp, multipartPayload, PNG_BYTES, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  ctx = await makeTestApp({
    maxFileSizeBytes: 10 * 1024,
    maxRaastoTotalBytes: 25 * 1024,
  });
});

afterEach(async () => {
  await destroyTestApp(ctx);
});

function upload(name: string, filename: string, data: Buffer | string, contentType = 'application/octet-stream', fields: Record<string, string> = {}) {
  const { payload, headers } = multipartPayload([{ filename, contentType, data }], fields);
  return ctx.app.inject({ method: 'POST', url: `/api/raastos/${name}/items`, payload, headers });
}

describe('file upload', () => {
  it('stores a file and serves it back byte-identical', async () => {
    const data = Buffer.from('hello file contents');
    const res = await upload('up', 'notes.bin', data);
    expect(res.statusCode).toBe(201);
    const { item } = res.json();
    expect(item).toMatchObject({ type: 'file', name: 'notes.bin', size: data.length });
    const blob = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/up/items/${item.id}/blob`,
    });
    expect(blob.statusCode).toBe(200);
    expect(blob.rawPayload.equals(data)).toBe(true);
  });

  it('sniffs PNG magic bytes into an image item', async () => {
    const res = await upload('up', 'shot.dat', PNG_BYTES, 'application/octet-stream');
    const { item } = res.json();
    expect(item.type).toBe('image');
    expect(item.mime).toBe('image/png');
    expect(item.meta.mimeTrusted).toBe(true);
  });

  it('round-trips groupId', async () => {
    const res = await upload('up', 'a.txt', 'aaa', 'text/plain', { groupId: 'grp_12345' });
    expect(res.json().item.groupId).toBe('grp_12345');
    const bad = await upload('up', 'b.txt', 'bbb', 'text/plain', { groupId: 'bad id!!' });
    expect(bad.json().item.groupId).toBeNull();
  });

  it('rejects an over-size file with 413 and leaves no stray files', async () => {
    const res = await upload('up', 'big.bin', Buffer.alloc(11 * 1024, 7));
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('FILE_TOO_LARGE');
    expect(fs.readdirSync(path.join(ctx.dir, 'tmp'))).toHaveLength(0);
    const blobsDir = path.join(ctx.dir, 'blobs', 'up');
    expect(!fs.existsSync(blobsDir) || fs.readdirSync(blobsDir).length === 0).toBe(true);
    const snap = await ctx.app.inject({ method: 'GET', url: '/api/raastos/up' });
    expect(snap.json().items).toHaveLength(0);
  });

  it('enforces the per-raasto quota with 413', async () => {
    expect((await upload('up', 'one.bin', Buffer.alloc(10 * 1024))).statusCode).toBe(201);
    expect((await upload('up', 'two.bin', Buffer.alloc(10 * 1024))).statusCode).toBe(201);
    const res = await upload('up', 'three.bin', Buffer.alloc(10 * 1024));
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('RAASTO_QUOTA_EXCEEDED');
    expect(fs.readdirSync(path.join(ctx.dir, 'tmp'))).toHaveLength(0);
  });

  it('enforces the quota against concurrent uploads, not just sequential ones', async () => {
    // three 10 KB uploads race a 25 KB cap: route-level pre-checks all pass on
    // the same stale total, so only the in-transaction check can stop the third
    const results = await Promise.all([
      upload('up', 'a.bin', Buffer.alloc(10 * 1024)),
      upload('up', 'b.bin', Buffer.alloc(10 * 1024)),
      upload('up', 'c.bin', Buffer.alloc(10 * 1024)),
    ]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 201, 413]);
    const snap = await ctx.app.inject({ method: 'GET', url: '/api/raastos/up' });
    expect(snap.json().items).toHaveLength(2);
    // the rejected upload's blob must not linger on disk
    const blobsDir = path.join(ctx.dir, 'blobs', 'up');
    expect(fs.readdirSync(blobsDir)).toHaveLength(2);
  });

  it('returns 400 when the multipart body has no file', async () => {
    const { payload, headers } = multipartPayload([], { groupId: 'grp_12345' });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/up/items',
      payload,
      headers,
    });
    expect(res.statusCode).toBe(400);
  });

  it('frees quota when a file item is deleted', async () => {
    const created = await upload('up', 'one.bin', Buffer.alloc(10 * 1024));
    const id = created.json().item.id;
    await ctx.app.inject({ method: 'DELETE', url: `/api/raastos/up/items/${id}` });
    expect(ctx.deps.store.getRaasto('up')?.totalBytes).toBe(0);
    expect(fs.existsSync(path.join(ctx.dir, 'blobs', 'up', id))).toBe(false);
  });
});

describe('file card enrichment', () => {
  it('captures a snippet for uploaded text files', async () => {
    const res = await upload('up', 'notes.txt', 'First line of the plan\nSecond line here\n' + 'x'.repeat(400), 'text/plain');
    expect(res.statusCode).toBe(201);
    const snippet = res.json().item.meta.snippet as string;
    expect(snippet.startsWith('First line of the plan')).toBe(true);
    expect(snippet.length).toBeLessThanOrEqual(240);
  });

  it('counts the entries of an uploaded zip', async () => {
    const { ZipArchive } = await import('archiver');
    const zip = new ZipArchive({ store: true });
    zip.append('one', { name: 'a.txt' });
    zip.append('two', { name: 'b.txt' });
    zip.append('three', { name: 'dir/c.txt' });
    void zip.finalize();
    const chunks: Buffer[] = [];
    for await (const chunk of zip) chunks.push(chunk as Buffer);
    const res = await upload('up', 'bundle.zip', Buffer.concat(chunks), 'application/zip');
    expect(res.statusCode).toBe(201);
    expect(res.json().item.meta.entries).toBe(3);
  });

  it('leaves binary files without a snippet', async () => {
    const res = await upload('up', 'raw.bin', Buffer.from([1, 2, 3, 4]));
    expect(res.json().item.meta.snippet).toBeUndefined();
  });
});
