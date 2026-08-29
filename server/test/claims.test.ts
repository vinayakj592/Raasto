import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { destroyTestApp, makeTestApp, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  ctx = await makeTestApp();
});

afterEach(async () => {
  await destroyTestApp(ctx);
});

function sessionCookie(res: { headers: Record<string, unknown> }, name: string): string {
  const raw = res.headers['set-cookie'];
  const all = Array.isArray(raw) ? raw : [raw as string];
  const hit = all.find((c) => c?.startsWith(`rs_${name}=`));
  expect(hit).toBeDefined();
  return hit!.split(';')[0]!;
}

async function claim(name: string, pin = '482716'): Promise<string> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/api/raastos/${name}/claim`,
    payload: { pin },
  });
  expect(res.statusCode).toBe(200);
  return sessionCookie(res, name);
}

describe('claiming', () => {
  it('claims an empty name and starts an unlocked session', async () => {
    const cookie = await claim('mine');
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/mine',
      headers: { cookie },
    });
    expect(res.json().raasto).toMatchObject({ claimed: true, locked: false, exists: true });
  });

  it('rejects a second claim and bad PINs', async () => {
    await claim('mine');
    const again = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/claim',
      payload: { pin: '111111' },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_CLAIMED');
    for (const pin of ['12345', '1234567', 'abcdef', 12345, null]) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/other/claim',
        payload: { pin },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('keeps existing items when an active raasto is claimed', async () => {
    await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/items',
      payload: { content: 'hello' },
    });
    const cookie = await claim('mine');
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/mine',
      headers: { cookie },
    });
    expect(res.json().items).toHaveLength(1);
  });
});

describe('locked access', () => {
  it('hides the snapshot and blocks every content route without a session', async () => {
    await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/items',
      payload: { content: 'secret' },
    });
    await claim('mine');

    const snap = await ctx.app.inject({ method: 'GET', url: '/api/raastos/mine' });
    expect(snap.statusCode).toBe(200);
    expect(snap.json().raasto).toMatchObject({ claimed: true, locked: true, totalBytes: 0 });
    expect(snap.json().items).toEqual([]);

    const post = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/items',
      payload: { content: 'nope' },
    });
    expect(post.statusCode).toBe(401);
    expect(post.json().error.code).toBe('LOCKED');

    const events = await ctx.app.inject({ method: 'GET', url: '/api/raastos/mine/events' });
    expect(events.statusCode).toBe(401);

    const clear = await ctx.app.inject({ method: 'DELETE', url: '/api/raastos/mine/items' });
    expect(clear.statusCode).toBe(401);
  });

  it('unlocks with the right PIN and rejects the wrong one', async () => {
    await claim('mine', '482716');
    const bad = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/unlock',
      payload: { pin: '000000' },
    });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('PIN_INVALID');

    const good = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/unlock',
      payload: { pin: '482716' },
    });
    expect(good.statusCode).toBe(200);
    const cookie = sessionCookie(good, 'mine');
    const snap = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/mine',
      headers: { cookie },
    });
    expect(snap.json().raasto.locked).toBe(false);
  });

  it('locking revokes the session server-side', async () => {
    const cookie = await claim('mine');
    await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/lock',
      headers: { cookie },
    });
    const snap = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/mine',
      headers: { cookie },
    });
    expect(snap.json().raasto.locked).toBe(true);
  });
});

describe('pin change and release', () => {
  it('changes the PIN and revokes other sessions', async () => {
    const first = await claim('mine', '482716');
    const other = sessionCookie(
      await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/mine/unlock',
        payload: { pin: '482716' },
      }),
      'mine',
    );
    const change = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/pin',
      headers: { cookie: first },
      payload: { pin: '482716', newPin: '905641' },
    });
    expect(change.statusCode).toBe(200);
    const stale = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/mine',
      headers: { cookie: other },
    });
    expect(stale.json().raasto.locked).toBe(true);
    const unlock = await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/unlock',
      payload: { pin: '905641' },
    });
    expect(unlock.statusCode).toBe(200);
  });

  it('releases the claim with the PIN; items survive, address unlocks', async () => {
    const cookie = await claim('mine', '482716');
    await ctx.app.inject({
      method: 'POST',
      url: '/api/raastos/mine/items',
      headers: { cookie },
      payload: { content: 'still here' },
    });
    const denied = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/raastos/mine/claim',
      payload: { pin: '000000' },
    });
    expect(denied.statusCode).toBe(401);
    const release = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/raastos/mine/claim',
      payload: { pin: '482716' },
    });
    expect(release.statusCode).toBe(200);
    const snap = await ctx.app.inject({ method: 'GET', url: '/api/raastos/mine' });
    expect(snap.json().raasto).toMatchObject({ claimed: false, locked: false });
    expect(snap.json().items).toHaveLength(1);
  });
});
