import { describe, expect, it } from 'vitest';
import { MAX_SIGNAL_BYTES } from '@raasto/shared';
import { destroyTestApp, makeTestApp, type TestCtx } from './helpers.js';

/** Reads SSE frames off a hijacked events stream without a real socket. */
function sseCollector() {
  const frames: Array<{ event: string; data: unknown }> = [];
  let buffer = '';
  return {
    frames,
    write(chunk: string) {
      buffer += chunk;
      let i: number;
      while ((i = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        const event = /^event: (.+)$/m.exec(frame)?.[1];
        const data = /^data: (.+)$/m.exec(frame)?.[1];
        if (event) frames.push({ event, data: data ? JSON.parse(data) : null });
      }
    },
    end() {},
  };
}

/**
 * The events route hijacks the reply, so app.inject() cannot drive it.
 * Subscribing through the hub directly exercises the same code paths the
 * route uses — peer bookkeeping and delivery — without a socket.
 */
function join(ctx: TestCtx, raasto: string, id: string, label: string) {
  const sub = { ...sseCollector(), peer: { id, label } };
  const existing = ctx.deps.hub.peers(raasto);
  ctx.deps.hub.publishExcept(raasto, sub, 'peer:joined', { peer: sub.peer });
  const off = ctx.deps.hub.subscribe(raasto, sub);
  return { sub, existing, off };
}

describe('direct transfer signalling', () => {
  it('shows a joining device who is already here, and tells them about it', async () => {
    const ctx = await makeTestApp();
    try {
      const a = join(ctx, 'road', 'a'.repeat(16), 'Laptop');
      expect(a.existing).toEqual([]);

      const b = join(ctx, 'road', 'b'.repeat(16), 'Phone');
      // the newcomer sees the one already there
      expect(b.existing).toEqual([{ id: 'a'.repeat(16), label: 'Laptop' }]);
      // and the one already there hears about the newcomer, exactly once
      expect(a.sub.frames.filter((f) => f.event === 'peer:joined')).toEqual([
        { event: 'peer:joined', data: { peer: { id: 'b'.repeat(16), label: 'Phone' } } },
      ]);
      // the newcomer is not told about itself
      expect(b.sub.frames.filter((f) => f.event === 'peer:joined')).toEqual([]);

      a.off();
      b.off();
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('relays a signal to the named peer only', async () => {
    const ctx = await makeTestApp();
    try {
      const a = join(ctx, 'road', 'a'.repeat(16), 'Laptop');
      const b = join(ctx, 'road', 'b'.repeat(16), 'Phone');
      const c = join(ctx, 'road', 'c'.repeat(16), 'Tablet');

      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/signal',
        payload: { from: 'a'.repeat(16), to: 'b'.repeat(16), kind: 'offer', payload: { sdp: 'v=0' } },
      });
      expect(res.statusCode).toBe(200);

      const delivered = b.sub.frames.filter((f) => f.event === 'peer:signal');
      expect(delivered).toHaveLength(1);
      expect(delivered[0]!.data).toMatchObject({
        from: 'a'.repeat(16),
        to: 'b'.repeat(16),
        kind: 'offer',
        payload: { sdp: 'v=0' },
      });
      // nobody else is copied in
      expect(c.sub.frames.filter((f) => f.event === 'peer:signal')).toEqual([]);
      expect(a.sub.frames.filter((f) => f.event === 'peer:signal')).toEqual([]);

      a.off();
      b.off();
      c.off();
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('stamps the address it observed, and ignores one the sender claims', async () => {
    const ctx = await makeTestApp();
    try {
      const b = join(ctx, 'road', 'b'.repeat(16), 'Phone');
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/signal',
        remoteAddress: '192.168.1.50',
        payload: {
          from: 'a'.repeat(16),
          to: 'b'.repeat(16),
          kind: 'ice',
          payload: { candidate: 'x' },
          // the other device uses this to build a candidate it will connect
          // to, so a caller must never get to choose it
          fromIp: '10.9.9.9',
        },
      });
      expect(res.statusCode).toBe(200);
      const envelope = b.sub.frames.find((f) => f.event === 'peer:signal')!.data as {
        fromIp: string;
      };
      expect(envelope.fromIp).toBe('192.168.1.50');
      b.off();
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('refuses to be a data path', async () => {
    const ctx = await makeTestApp();
    try {
      const b = join(ctx, 'road', 'b'.repeat(16), 'Phone');
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/signal',
        payload: {
          from: 'a'.repeat(16),
          to: 'b'.repeat(16),
          kind: 'ice',
          payload: 'x'.repeat(MAX_SIGNAL_BYTES + 1),
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('INVALID_REQUEST');
      expect(b.sub.frames.filter((f) => f.event === 'peer:signal')).toEqual([]);
      b.off();
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('rejects malformed ids and unknown kinds', async () => {
    const ctx = await makeTestApp();
    try {
      const bad = [
        { from: 'short', to: 'b'.repeat(16), kind: 'offer' },
        { from: 'a'.repeat(16), to: 'nope!', kind: 'offer' },
        { from: 'a'.repeat(16), to: 'b'.repeat(16), kind: 'evict' },
      ];
      for (const payload of bad) {
        const res = await ctx.app.inject({
          method: 'POST',
          url: '/api/raastos/road/signal',
          payload,
        });
        expect(res.statusCode).toBe(400);
      }
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('says so when the other device has gone', async () => {
    const ctx = await makeTestApp();
    try {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/signal',
        payload: { from: 'a'.repeat(16), to: 'b'.repeat(16), kind: 'offer', payload: {} },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('PEER_NOT_FOUND');
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('does not signal into a locked raasto', async () => {
    const ctx = await makeTestApp();
    try {
      await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/items',
        payload: { type: 'text', content: 'hello' },
      });
      await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/claim',
        payload: { pin: '123456' },
      });
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/raastos/road/signal',
        payload: { from: 'a'.repeat(16), to: 'b'.repeat(16), kind: 'offer', payload: {} },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('LOCKED');
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('advertises ICE servers, and can be turned off entirely', async () => {
    const on = await makeTestApp();
    try {
      const res = await on.app.inject({ method: 'GET', url: '/api/ice' });
      expect(res.json().enabled).toBe(true);
      expect(res.json().iceServers[0].urls).toContain('stun:stun.l.google.com:19302');
    } finally {
      await destroyTestApp(on);
    }

    const off = await makeTestApp({ p2pEnabled: false, stunUrls: [] });
    try {
      expect((await off.app.inject({ method: 'GET', url: '/api/ice' })).json()).toEqual({
        iceServers: [],
        enabled: false,
      });
      const res = await off.app.inject({
        method: 'POST',
        url: '/api/raastos/road/signal',
        payload: { from: 'a'.repeat(16), to: 'b'.repeat(16), kind: 'offer', payload: {} },
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await destroyTestApp(off);
    }
  });
});
