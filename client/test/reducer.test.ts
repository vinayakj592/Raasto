import { describe, expect, it } from 'vitest';
import type { RaastoSnapshot, Item } from '@raasto/shared';
import { storeReducer, initialStoreState, type StoreState } from '../src/state/reducer.js';
import { buildFeed } from '../src/lib/feed.js';

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: Math.random().toString(36).slice(2, 10),
    raastoId: 'test',
    type: 'text',
    groupId: null,
    name: null,
    mime: null,
    size: 4,
    content: 'test',
    meta: {},
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeSnapshot(items: Item[], seq: number): RaastoSnapshot {
  return {
    raasto: {
      name: 'test',
      exists: true,
      seq,
      expiresAt: Date.now() + 3_600_000,
      totalBytes: 0,
      createdAt: 1,
      claimed: false,
      locked: false,
    },
    items,
    limits: {
      maxFileSizeBytes: 1000,
      maxRaastoTotalBytes: 10_000,
      maxTextLength: 100,
      maxItemsPerRaasto: 10,
      retentionHours: 24,
    },
  };
}

function ready(items: Item[], seq: number): StoreState {
  return storeReducer(initialStoreState, { type: 'snapshot', snapshot: makeSnapshot(items, seq) });
}

describe('storeReducer', () => {
  it('loads a snapshot sorted newest-first', () => {
    const older = makeItem({ id: 'a', createdAt: 100 });
    const newer = makeItem({ id: 'b', createdAt: 200 });
    const state = ready([older, newer], 2);
    expect(state.status).toBe('ready');
    expect(state.items.map((i) => i.id)).toEqual(['b', 'a']);
    expect(state.lastSeq).toBe(2);
  });

  it('applies SSE events with newer seq and ignores stale ones', () => {
    let state = ready([], 5);
    const item = makeItem({ id: 'x' });
    state = storeReducer(state, { type: 'item-added', item, seq: 6 });
    expect(state.items).toHaveLength(1);
    expect(state.lastSeq).toBe(6);
    // duplicate delivery of the same seq is a no-op
    state = storeReducer(state, { type: 'item-added', item, seq: 6 });
    expect(state.items).toHaveLength(1);
    // stale event about an already-refetched change is ignored
    state = storeReducer(state, { type: 'item-deleted', id: 'x', seq: 4 });
    expect(state.items).toHaveLength(1);
  });

  it('upserts local HTTP responses idempotently with the SSE echo', () => {
    let state = ready([], 0);
    const item = makeItem({ id: 'x' });
    state = storeReducer(state, { type: 'local-item', item, seq: 1 });
    state = storeReducer(state, { type: 'item-added', item, seq: 1 });
    expect(state.items).toHaveLength(1);
    expect(state.lastSeq).toBe(1);
  });

  it('handles delete, clear, and expiry', () => {
    let state = ready([makeItem({ id: 'a' }), makeItem({ id: 'b' })], 2);
    state = storeReducer(state, { type: 'item-deleted', id: 'a', seq: 3 });
    expect(state.items.map((i) => i.id)).toEqual(['b']);
    state = storeReducer(state, { type: 'cleared', seq: 4 });
    expect(state.items).toEqual([]);
    state = storeReducer(state, { type: 'expired' });
    expect(state.status).toBe('expired');
  });

  it('marks an updated item in place', () => {
    let state = ready([makeItem({ id: 'a', content: 'old' })], 1);
    state = storeReducer(state, {
      type: 'item-updated',
      item: makeItem({ id: 'a', content: 'new' }),
      seq: 2,
    });
    expect(state.items[0]?.content).toBe('new');
  });
});

describe('buildFeed', () => {
  it('groups multi-file uploads and leaves singles alone', () => {
    const items = [
      makeItem({ id: 'c', type: 'file', groupId: 'g1', createdAt: 300 }),
      makeItem({ id: 'b', type: 'file', groupId: 'g1', createdAt: 250 }),
      makeItem({ id: 'a', type: 'text', createdAt: 200 }),
      makeItem({ id: 's', type: 'file', groupId: 'g2', createdAt: 100 }),
    ];
    const feed = buildFeed(items, 'all');
    expect(feed.map((e) => e.kind)).toEqual(['group', 'item', 'item']);
    expect(feed[0]).toMatchObject({ kind: 'group', groupId: 'g1' });
    // a lone item with a groupId renders as a plain item
    expect(feed[2]).toMatchObject({ kind: 'item', item: { id: 's' } });
  });

  it('filters by type and re-evaluates groups within the filter', () => {
    const items = [
      makeItem({ id: 'img', type: 'image', groupId: 'g1', createdAt: 300 }),
      makeItem({ id: 'doc', type: 'file', groupId: 'g1', createdAt: 250 }),
    ];
    expect(buildFeed(items, 'image')).toEqual([
      { kind: 'item', item: items[0] },
    ]);
    expect(buildFeed(items, 'all')[0]?.kind).toBe('group');
  });
});
