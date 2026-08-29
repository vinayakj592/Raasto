import type { RaastoInfo, RaastoLimits, RaastoSnapshot, Item } from '@raasto/shared';

export type Connection = 'connecting' | 'live' | 'offline';

export interface StoreState {
  status: 'loading' | 'ready' | 'expired' | 'error';
  errorCode: string | null;
  raasto: RaastoInfo | null;
  items: Item[];
  lastSeq: number;
  connection: Connection;
  limits: RaastoLimits | null;
}

export type StoreAction =
  | { type: 'snapshot'; snapshot: RaastoSnapshot }
  | { type: 'snapshot-error'; code: string }
  | { type: 'connection'; value: Connection }
  | { type: 'item-added'; item: Item; seq: number }
  | { type: 'item-updated'; item: Item; seq: number }
  | { type: 'item-deleted'; id: string; seq: number }
  | { type: 'cleared'; seq: number }
  | { type: 'expired' }
  | { type: 'local-item'; item: Item; seq: number }
  | { type: 'local-delete'; id: string }
  | { type: 'local-clear' };

export const initialStoreState: StoreState = {
  status: 'loading',
  errorCode: null,
  raasto: null,
  items: [],
  lastSeq: 0,
  connection: 'connecting',
  limits: null,
};

function sortItems(items: Item[]): Item[] {
  return [...items].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
}

function upsert(items: Item[], item: Item): Item[] {
  const without = items.filter((i) => i.id !== item.id);
  return sortItems([...without, item]);
}

function bumpedRaasto(raasto: RaastoInfo | null, seq: number, retentionHours?: number): RaastoInfo | null {
  if (!raasto) return raasto;
  const now = Date.now();
  return {
    ...raasto,
    exists: true,
    seq: Math.max(raasto.seq, seq),
    expiresAt: retentionHours ? now + retentionHours * 3_600_000 : raasto.expiresAt,
  };
}

export function storeReducer(state: StoreState, action: StoreAction): StoreState {
  switch (action.type) {
    case 'snapshot': {
      const { snapshot } = action;
      return {
        ...state,
        status: 'ready',
        errorCode: null,
        raasto: snapshot.raasto,
        items: sortItems(snapshot.items),
        lastSeq: snapshot.raasto.seq,
        limits: snapshot.limits,
      };
    }
    case 'snapshot-error':
      return { ...state, status: state.status === 'ready' ? 'ready' : 'error', errorCode: action.code };
    case 'connection':
      return { ...state, connection: action.value };
    case 'item-added':
    case 'item-updated': {
      // Stale or duplicate SSE deliveries (seq already seen) are ignored
      if (action.seq <= state.lastSeq) return state;
      return {
        ...state,
        items: upsert(state.items, action.item),
        lastSeq: action.seq,
        raasto: bumpedRaasto(state.raasto, action.seq, state.limits?.retentionHours),
      };
    }
    case 'item-deleted': {
      if (action.seq <= state.lastSeq) return state;
      return {
        ...state,
        items: state.items.filter((i) => i.id !== action.id),
        lastSeq: action.seq,
        raasto: bumpedRaasto(state.raasto, action.seq, state.limits?.retentionHours),
      };
    }
    case 'cleared': {
      if (action.seq <= state.lastSeq) return state;
      return {
        ...state,
        items: [],
        lastSeq: action.seq,
        raasto: bumpedRaasto(state.raasto, action.seq, state.limits?.retentionHours),
      };
    }
    case 'expired':
      return { ...state, status: 'expired', items: [], raasto: null };
    case 'local-item': {
      // HTTP responses apply unconditionally (idempotent upsert); the SSE echo
      // of the same mutation is then skipped by the seq gate.
      return {
        ...state,
        status: 'ready',
        items: upsert(state.items, action.item),
        lastSeq: Math.max(state.lastSeq, action.seq),
        raasto: bumpedRaasto(state.raasto, action.seq, state.limits?.retentionHours),
      };
    }
    case 'local-delete':
      return { ...state, items: state.items.filter((i) => i.id !== action.id) };
    case 'local-clear':
      return { ...state, items: [] };
    default:
      return state;
  }
}
