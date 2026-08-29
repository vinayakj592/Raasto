import type { PeerInfo, SseEventName } from '@raasto/shared';

export interface SseSubscriber {
  write(chunk: string): void;
  end(): void;
  /** Set when this connection announced itself as a direct-transfer peer. */
  peer?: PeerInfo;
}

export class SseHub {
  private readonly byRaasto = new Map<string, Set<SseSubscriber>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  subscribe(raastoId: string, subscriber: SseSubscriber): () => void {
    let set = this.byRaasto.get(raastoId);
    if (!set) {
      set = new Set();
      this.byRaasto.set(raastoId, set);
    }
    set.add(subscriber);
    return () => {
      const current = this.byRaasto.get(raastoId);
      if (!current) return;
      current.delete(subscriber);
      if (current.size === 0) this.byRaasto.delete(raastoId);
    };
  }

  publish(raastoId: string, event: SseEventName, data: unknown, id?: number): void {
    const set = this.byRaasto.get(raastoId);
    if (!set || set.size === 0) return;
    const idLine = id === undefined ? '' : `id: ${id}\n`;
    const frame = `event: ${event}\n${idLine}data: ${JSON.stringify(data)}\n\n`;
    for (const sub of set) {
      try {
        sub.write(frame);
      } catch {
        set.delete(sub);
      }
    }
  }

  /** Same as publish, but skips one subscriber — the one that caused it. */
  publishExcept(
    raastoId: string,
    except: SseSubscriber,
    event: SseEventName,
    data: unknown,
  ): void {
    const set = this.byRaasto.get(raastoId);
    if (!set || set.size === 0) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const sub of set) {
      if (sub === except) continue;
      try {
        sub.write(frame);
      } catch {
        set.delete(sub);
      }
    }
  }

  /** Everyone on this raasto who announced a peer id, `except` aside. */
  peers(raastoId: string, except?: SseSubscriber): PeerInfo[] {
    const set = this.byRaasto.get(raastoId);
    if (!set) return [];
    const out: PeerInfo[] = [];
    for (const sub of set) {
      if (sub === except || !sub.peer) continue;
      out.push(sub.peer);
    }
    return out;
  }

  /** Delivers to one peer. False means nobody on this raasto has that id. */
  sendToPeer(raastoId: string, peerId: string, event: SseEventName, data: unknown): boolean {
    const set = this.byRaasto.get(raastoId);
    if (!set) return false;
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    let delivered = false;
    for (const sub of set) {
      if (sub.peer?.id !== peerId) continue;
      try {
        sub.write(frame);
        delivered = true;
      } catch {
        set.delete(sub);
      }
    }
    return delivered;
  }

  closeRaasto(raastoId: string): void {
    const set = this.byRaasto.get(raastoId);
    if (!set) return;
    for (const sub of set) {
      try {
        sub.end();
      } catch {
        // already gone
      }
    }
    this.byRaasto.delete(raastoId);
  }

  subscriberCount(raastoId: string): number {
    return this.byRaasto.get(raastoId)?.size ?? 0;
  }

  startHeartbeat(intervalMs = 25_000): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      for (const [, set] of this.byRaasto) {
        for (const sub of set) {
          try {
            sub.write(': hb\n\n');
          } catch {
            set.delete(sub);
          }
        }
      }
    }, intervalMs);
    this.heartbeatTimer.unref();
  }

  stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  closeAll(): void {
    for (const raastoId of [...this.byRaasto.keys()]) {
      this.closeRaasto(raastoId);
    }
  }
}
