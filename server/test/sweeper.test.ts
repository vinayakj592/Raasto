import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sweepOnce } from '../src/lib/sweeper.js';
import { destroyTestApp, makeTestApp, multipartPayload, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  ctx = await makeTestApp({ retentionHours: 1 });
});

afterEach(async () => {
  await destroyTestApp(ctx);
});

describe('sweeper', () => {
  it('removes expired raastos, their rows, and their blobs', async () => {
    const { payload, headers } = multipartPayload([
      { filename: 'f.bin', contentType: 'application/octet-stream', data: 'blobby' },
    ]);
    await ctx.app.inject({ method: 'POST', url: '/api/raastos/old/items', payload, headers });
    await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/fresh/items',
      payload: { content: 'stay' },
    });

    const twoHoursLater = Date.now() + 2 * 60 * 60 * 1000;
    ctx.deps.store.touch('fresh', twoHoursLater);

    const removed = await sweepOnce(
      {
        store: ctx.deps.store,
        blobs: ctx.deps.blobs,
        hub: ctx.deps.hub,
        retentionHours: 1,
      },
      twoHoursLater,
    );
    expect(removed).toBe(1);
    expect(ctx.deps.store.getRaasto('old')).toBeNull();
    expect(ctx.deps.store.getRaasto('fresh')).not.toBeNull();
    expect(fs.existsSync(path.join(ctx.dir, 'blobs', 'old'))).toBe(false);
  });

  it('cleans stale tmp files but keeps recent ones', async () => {
    const stale = path.join(ctx.dir, 'tmp', 'stale-upload');
    const recent = path.join(ctx.dir, 'tmp', 'recent-upload');
    fs.writeFileSync(stale, 'x');
    fs.writeFileSync(recent, 'y');
    const old = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
    fs.utimesSync(stale, old, old);

    await sweepOnce(
      { store: ctx.deps.store, blobs: ctx.deps.blobs, hub: ctx.deps.hub, retentionHours: 1 },
      Date.now(),
    );
    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.existsSync(recent)).toBe(true);
  });
});
