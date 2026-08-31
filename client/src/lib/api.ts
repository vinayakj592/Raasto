import type {
  RaastoSnapshot,
  ErrorCode,
  IceConfig,
  Item,
  SignalEnvelope,
} from '@raasto/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK',
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'NETWORK', 'You appear to be offline — check your connection.');
  }
  if (!res.ok) {
    let code: ErrorCode | 'NETWORK' = 'INTERNAL';
    let message = 'Something went wrong.';
    try {
      const body = (await res.json()) as { error?: { code?: ErrorCode; message?: string } };
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

export const api = {
  ice(): Promise<IceConfig> {
    return request('/api/ice');
  },

  signal(name: string, envelope: SignalEnvelope): Promise<{ delivered: true }> {
    return request(`/api/raastos/${name}/signal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(envelope),
    });
  },

  snapshot(name: string): Promise<RaastoSnapshot> {
    return request(`/api/raastos/${name}`);
  },

  claim(name: string, pin: string): Promise<{ ok: true }> {
    return request(`/api/raastos/${name}/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
  },

  unlock(name: string, pin: string): Promise<{ ok: true }> {
    return request(`/api/raastos/${name}/unlock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
  },

  lock(name: string): Promise<{ ok: true }> {
    return request(`/api/raastos/${name}/lock`, { method: 'POST' });
  },

  changePin(name: string, pin: string, newPin: string): Promise<{ ok: true }> {
    return request(`/api/raastos/${name}/pin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin, newPin }),
    });
  },

  release(name: string, pin: string): Promise<{ ok: true }> {
    return request(`/api/raastos/${name}/claim`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
  },

  createInline(name: string, content: string): Promise<{ item: Item; seq: number }> {
    return request(`/api/raastos/${name}/items`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    });
  },

  updateItem(name: string, id: string, content: string): Promise<{ item: Item; seq: number }> {
    return request(`/api/raastos/${name}/items/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    });
  },

  deleteItem(name: string, id: string): Promise<{ ok: true; seq: number }> {
    return request(`/api/raastos/${name}/items/${id}`, { method: 'DELETE' });
  },

  clearAll(name: string): Promise<{ ok: true; seq: number }> {
    return request(`/api/raastos/${name}/items`, { method: 'DELETE' });
  },

  blobUrl(name: string, id: string, download = false): string {
    return `/api/raastos/${name}/items/${id}/blob${download ? '?download=1' : ''}`;
  },

  /** Server-proxied favicon for a link item. */
  iconUrl(name: string, id: string): string {
    return `/api/raastos/${name}/items/${id}/icon`;
  },

  /** Group download; the server endpoint is live, the group UI is roadmap. */
  zipUrl(name: string, groupId: string): string {
    return `/api/raastos/${name}/groups/${groupId}/zip`;
  },

  /** Naming a peer here is what puts this tab in the raasto's device list. */
  eventsUrl(name: string, peer?: { id: string; label: string }): string {
    const base = `/api/raastos/${name}/events`;
    if (!peer) return base;
    const q = new URLSearchParams({ peer: peer.id, label: peer.label });
    return `${base}?${q.toString()}`;
  },

  /** Presence goodbye for sendBeacon — a closing tab has no time for more. */
  leaveUrl(name: string, peerId: string): string {
    return `/api/raastos/${name}/peers/${peerId}/leave`;
  },
};
