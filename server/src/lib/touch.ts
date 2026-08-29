import type { Store } from '../store.js';

const THROTTLE_MS = 60_000;

/**
 * Keeps viewed raastos alive without a DB write per request.
 */
export class ActivityToucher {
  private readonly lastTouch = new Map<string, number>();

  constructor(private readonly store: Store) {}

  maybeTouch(raastoId: string, now = Date.now()): void {
    const last = this.lastTouch.get(raastoId) ?? 0;
    if (now - last < THROTTLE_MS) return;
    this.lastTouch.set(raastoId, now);
    this.store.touch(raastoId, now);
  }

  forget(raastoId: string): void {
    this.lastTouch.delete(raastoId);
  }
}
