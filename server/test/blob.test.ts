import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { destroyTestApp, makeTestApp, multipartPayload, PNG_BYTES, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  ctx = await makeTestApp();
});

afterEach(async () => {
  await destroyTestApp(ctx);
});

async function uploadAndGetId(filename: string, data: Buffer | string, contentType: string) {
  const { payload, headers } = multipartPayload([{ filename, contentType, data }]);
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/raastos/bb/items',
    payload,
    headers,
  });
  return res.json().item.id as string;
}

describe('blob serving', () => {
  it('serves sniffed images inline with hardening headers', async () => {
    const id = await uploadAndGetId('pic.png', PNG_BYTES, 'image/png');
    const res = await ctx.app.inject({ method: 'GET', url: `/api/raastos/bb/items/${id}/blob` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toContain('inline');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(res.headers['accept-ranges']).toBe('bytes');
  });

  it('never serves uploaded HTML as text/html', async () => {
    const id = await uploadAndGetId('evil.html', '<script>alert(1)</script>', 'text/html');
    const res = await ctx.app.inject({ method: 'GET', url: `/api/raastos/bb/items/${id}/blob` });
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
  });

  it('never serves uploaded SVG as image/svg+xml', async () => {
    const id = await uploadAndGetId('img.svg', '<svg onload="alert(1)"/>', 'image/svg+xml');
    const res = await ctx.app.inject({ method: 'GET', url: `/api/raastos/bb/items/${id}/blob` });
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
  });

  it('forces attachment for unknown binary types', async () => {
    const id = await uploadAndGetId('data.xyz9', Buffer.from([1, 2, 3]), 'application/weird');
    const res = await ctx.app.inject({ method: 'GET', url: `/api/raastos/bb/items/${id}/blob` });
    expect(res.headers['content-disposition']).toContain('attachment');
  });

  it('honors ?download=1', async () => {
    const id = await uploadAndGetId('pic.png', PNG_BYTES, 'image/png');
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/bb/items/${id}/blob?download=1`,
    });
    expect(res.headers['content-disposition']).toContain('attachment');
  });

  it('serves correct 206 ranges', async () => {
    const data = Buffer.from('0123456789abcdef');
    const id = await uploadAndGetId('data.bin', data, 'application/octet-stream');
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/bb/items/${id}/blob`,
      headers: { range: 'bytes=4-9' },
    });
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 4-9/${data.length}`);
    expect(res.rawPayload.toString()).toBe('456789');

    const suffix = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/bb/items/${id}/blob`,
      headers: { range: 'bytes=-4' },
    });
    expect(suffix.statusCode).toBe(206);
    expect(suffix.rawPayload.toString()).toBe('cdef');

    const open = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/bb/items/${id}/blob`,
      headers: { range: 'bytes=10-' },
    });
    expect(open.statusCode).toBe(206);
    expect(open.rawPayload.toString()).toBe('abcdef');
  });

  it('rejects unsatisfiable ranges with 416', async () => {
    const id = await uploadAndGetId('data.bin', 'short', 'application/octet-stream');
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/bb/items/${id}/blob`,
      headers: { range: 'bytes=99-' },
    });
    expect(res.statusCode).toBe(416);
    expect(res.headers['content-range']).toBe('bytes */5');
  });

  it('404s for text items and missing items', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/bb/items',
      payload: { content: 'inline text' },
    });
    const textId = created.json().item.id;
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/raastos/bb/items/${textId}/blob`,
    });
    expect(res.statusCode).toBe(404);
    const missing = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/bb/items/zzz/blob',
    });
    expect(missing.statusCode).toBe(404);
  });
});
