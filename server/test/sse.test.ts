import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SseHub } from '../src/lib/sse-hub.js';
import { destroyTestApp, makeTestApp, type TestCtx } from './helpers.js';

describe('SseHub', () => {
  it('delivers events only to the right raasto', () => {
    const hub = new SseHub();
    const a: string[] = [];
    const b: string[] = [];
    hub.subscribe('raasto-a', { write: (c) => a.push(c), end: () => {} });
    hub.subscribe('raasto-b', { write: (c) => b.push(c), end: () => {} });
    hub.publish('raasto-a', 'item:added', { x: 1 }, 5);
    expect(a).toHaveLength(1);
    expect(a[0]).toContain('event: item:added');
    expect(a[0]).toContain('id: 5');
    expect(b).toHaveLength(0);
  });

  it('unsubscribes cleanly and drops broken subscribers', () => {
    const hub = new SseHub();
    const got: string[] = [];
    const unsub = hub.subscribe('br', { write: (c) => got.push(c), end: () => {} });
    hub.subscribe('br', {
      write: () => {
        throw new Error('broken pipe');
      },
      end: () => {},
    });
    hub.publish('br', 'item:added', {}, 1);
    expect(got).toHaveLength(1);
    expect(hub.subscriberCount('br')).toBe(1);
    unsub();
    expect(hub.subscriberCount('br')).toBe(0);
  });

  it('closes all subscribers for an expired raasto', () => {
    const hub = new SseHub();
    let ended = 0;
    hub.subscribe('br', { write: () => {}, end: () => (ended += 1) });
    hub.subscribe('br', { write: () => {}, end: () => (ended += 1) });
    hub.closeRaasto('br');
    expect(ended).toBe(2);
    expect(hub.subscriberCount('br')).toBe(0);
  });

  it('dropPeer replaces a zombie connection instead of letting it coexist', () => {
    const hub = new SseHub();
    let zombieEnded = 0;
    const zombie = {
      write: () => {},
      end: () => (zombieEnded += 1),
      peer: { id: 'phone-1', label: 'Android' },
    };
    hub.subscribe('br', zombie);
    hub.subscribe('br', { write: () => {}, end: () => {}, peer: { id: 'laptop-1', label: 'Mac' } });

    // the same tab reconnects with its old id
    hub.dropPeer('br', 'phone-1');
    hub.subscribe('br', { write: () => {}, end: () => {}, peer: { id: 'phone-1', label: 'Android' } });

    expect(zombieEnded).toBe(1);
    // cleared, so the dying connection's close handler stays silent
    expect(zombie.peer).toBeUndefined();
    const ids = hub.peers('br').map((p) => p.id).sort();
    expect(ids).toEqual(['laptop-1', 'phone-1']);
  });

  it('peers() lists each id once even while duplicates coexist', () => {
    const hub = new SseHub();
    hub.subscribe('br', { write: () => {}, end: () => {}, peer: { id: 'p1', label: 'A' } });
    hub.subscribe('br', { write: () => {}, end: () => {}, peer: { id: 'p1', label: 'A' } });
    expect(hub.peers('br')).toHaveLength(1);
  });
});

describe('SSE endpoint (integration)', () => {
  let ctx: TestCtx;

  beforeEach(async () => {
    ctx = await makeTestApp();
  });

  afterEach(async () => {
    await destroyTestApp(ctx);
  });

  it('streams connected + live events over a real socket', async () => {
    await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const address = ctx.app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/raastos/live/events`, {
      signal: controller.signal,
    });
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const readUntil = async (marker: string) => {
      const deadline = Date.now() + 5000;
      while (!buffer.includes(marker)) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${marker}`);
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
    };

    await readUntil('event: connected');
    expect(buffer).toContain('retry: 2000');

    await fetch(`http://127.0.0.1:${port}/api/raastos/live/items`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'ping from another device' }),
    });
    await readUntil('event: item:added');
    expect(buffer).toContain('ping from another device');

    controller.abort();
  });
});
