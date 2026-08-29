import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { destroyTestApp, makeTestApp, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  ctx = await makeTestApp({ maxTextLength: 100, maxItemsPerRaasto: 3 });
});

afterEach(async () => {
  await destroyTestApp(ctx);
});

describe('raasto snapshot', () => {
  it('returns a virtual raasto without creating a row', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/raastos/ghost' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.raasto).toMatchObject({ name: 'ghost', exists: false, seq: 0, expiresAt: null });
    expect(body.items).toEqual([]);
    expect(body.limits.maxTextLength).toBe(100);
    expect(ctx.deps.store.getRaasto('ghost')).toBeNull();
  });

  it('rejects invalid and reserved names', async () => {
    for (const name of ['a', 'has space', 'api', 'x'.repeat(70)]) {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/raastos/${encodeURIComponent(name)}`,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('RAASTO_NAME_INVALID');
    }
  });

  it('normalizes names to lowercase', async () => {
    await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/MyRaasto/items',
      payload: { content: 'hi' },
    });
    const res = await ctx.app.inject({ method: 'GET', url: '/api/raastos/myraasto' });
    expect(res.json().raasto.exists).toBe(true);
    expect(res.json().items).toHaveLength(1);
  });
});

describe('inline items', () => {
  it('creates a text item and materializes the raasto', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { content: 'SELECT * FROM users' },
    });
    expect(res.statusCode).toBe(201);
    const { item, seq } = res.json();
    expect(item).toMatchObject({ type: 'text', content: 'SELECT * FROM users', size: 19 });
    expect(seq).toBe(1);
    expect(ctx.deps.store.getRaasto('tt')).not.toBeNull();
  });

  it('coerces a lone URL to a link item with host meta', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { type: 'text', content: '  https://github.com/foo/bar  ' },
    });
    expect(res.json().item).toMatchObject({
      type: 'link',
      content: 'https://github.com/foo/bar',
      meta: { host: 'github.com' },
    });
  });

  it('keeps non-URL content as text even when client claims link', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { type: 'link', content: 'not a url' },
    });
    expect(res.json().item.type).toBe('text');
  });

  it('rejects over-long text with TEXT_TOO_LONG', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { content: 'x'.repeat(101) },
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('TEXT_TOO_LONG');
  });

  it('rejects empty content', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { content: '   ' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_REQUEST');
  });

  it('enforces the per-raasto item limit', async () => {
    for (let i = 0; i < 3; i += 1) {
      await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/tt/items',
        payload: { content: `item ${i}` },
      });
    }
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { content: 'one too many' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ITEM_LIMIT_REACHED');
  });
});

describe('editing', () => {
  it('edits text and flips type when content becomes a URL', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { content: 'plain note' },
    });
    const id = created.json().item.id;
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/raastos/tt/items/${id}`,
      payload: { content: 'https://example.com/x' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().item).toMatchObject({ type: 'link', meta: { host: 'example.com' } });
  });

  it('404s for a missing item', async () => {
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/raastos/tt/items/nope',
      payload: { content: 'x' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('ITEM_NOT_FOUND');
  });
});

describe('deleting', () => {
  it('deletes an item and bumps seq', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/tt/items',
      payload: { content: 'bye' },
    });
    const id = created.json().item.id;
    const res = await ctx.app.inject({ method: 'DELETE', url: `/api/raastos/tt/items/${id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().seq).toBe(2);
    const snap = await ctx.app.inject({ method: 'GET', url: '/api/raastos/tt' });
    expect(snap.json().items).toHaveLength(0);
  });

  it('clears all items', async () => {
    for (let i = 0; i < 3; i += 1) {
      await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/tt/items',
        payload: { content: `item ${i}` },
      });
    }
    const res = await ctx.app.inject({ method: 'DELETE', url: '/api/raastos/tt/items' });
    expect(res.statusCode).toBe(200);
    const snap = await ctx.app.inject({ method: 'GET', url: '/api/raastos/tt' });
    expect(snap.json().items).toHaveLength(0);
    expect(snap.json().raasto.exists).toBe(true);
  });
});
