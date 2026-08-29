import type Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import type { Item, ItemMeta, ItemType } from '@raasto/shared';

interface RaastoRow {
  id: string;
  created_at: number;
  last_activity_at: number;
  total_bytes: number;
  seq: number;
  pin_hash: string | null;
  claimed_at: number | null;
}

interface ItemRow {
  id: string;
  raasto_id: string;
  type: ItemType;
  group_id: string | null;
  name: string | null;
  mime: string | null;
  size: number;
  content: string | null;
  meta: string;
  created_at: number;
  updated_at: number;
}

export interface RaastoRecord {
  id: string;
  createdAt: number;
  lastActivityAt: number;
  totalBytes: number;
  seq: number;
  pinHash: string | null;
  claimedAt: number | null;
}

export interface SessionRecord {
  raastoId: string;
  expiresAt: number;
}

/** Caps enforced inside the create transactions, immune to request races. */
export interface StoreCaps {
  maxTotalBytes: number;
  maxItems: number;
}

export class StoreLimitError extends Error {
  constructor(readonly code: 'RAASTO_QUOTA_EXCEEDED' | 'ITEM_LIMIT_REACHED') {
    super(code);
    this.name = 'StoreLimitError';
  }
}

export interface NewInlineItem {
  type: 'text' | 'link';
  name: string | null;
  content: string;
  meta: ItemMeta;
}

export interface NewFileItem {
  id: string;
  type: 'file' | 'image';
  groupId: string | null;
  name: string | null;
  mime: string;
  size: number;
  meta: ItemMeta;
}

function toRaasto(row: RaastoRow): RaastoRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at,
    totalBytes: row.total_bytes,
    seq: row.seq,
    pinHash: row.pin_hash,
    claimedAt: row.claimed_at,
  };
}

function toItem(row: ItemRow): Item {
  let meta: ItemMeta = {};
  try {
    meta = JSON.parse(row.meta) as ItemMeta;
  } catch {
    // ignore malformed meta
  }
  return {
    id: row.id,
    raastoId: row.raasto_id,
    type: row.type,
    groupId: row.group_id,
    name: row.name,
    mime: row.mime,
    size: row.size,
    content: row.content,
    meta,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class Store {
  constructor(private readonly db: Database.Database) {}

  getRaasto(id: string): RaastoRecord | null {
    const row = this.db.prepare('SELECT * FROM raastos WHERE id = ?').get(id) as
      | RaastoRow
      | undefined;
    return row ? toRaasto(row) : null;
  }

  listItems(raastoId: string): Item[] {
    const rows = this.db
      .prepare('SELECT * FROM items WHERE raasto_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(raastoId) as ItemRow[];
    return rows.map(toItem);
  }

  countItems(raastoId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM items WHERE raasto_id = ?')
      .get(raastoId) as { n: number };
    return row.n;
  }

  getItem(raastoId: string, itemId: string): Item | null {
    const row = this.db
      .prepare('SELECT * FROM items WHERE raasto_id = ? AND id = ?')
      .get(raastoId, itemId) as ItemRow | undefined;
    return row ? toItem(row) : null;
  }

  listGroupItems(raastoId: string, groupId: string): Item[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM items WHERE raasto_id = ? AND group_id = ? ORDER BY created_at ASC, rowid ASC',
      )
      .all(raastoId, groupId) as ItemRow[];
    return rows.map(toItem);
  }

  /** Creates the raasto row if it doesn't exist yet (claiming an empty name). */
  ensureRaasto(raastoId: string, now: number): void {
    this.db
      .prepare(
        'INSERT INTO raastos (id, created_at, last_activity_at, total_bytes, seq) VALUES (?, ?, ?, 0, 0) ON CONFLICT(id) DO NOTHING',
      )
      .run(raastoId, now, now);
  }

  setClaim(raastoId: string, pinHash: string, now: number): void {
    this.db
      .prepare('UPDATE raastos SET pin_hash = ?, claimed_at = ?, last_activity_at = ? WHERE id = ?')
      .run(pinHash, now, now, raastoId);
  }

  clearClaim(raastoId: string): void {
    const run = this.db.transaction(() => {
      this.db.prepare('DELETE FROM sessions WHERE raasto_id = ?').run(raastoId);
      this.db
        .prepare('UPDATE raastos SET pin_hash = NULL, claimed_at = NULL WHERE id = ?')
        .run(raastoId);
    });
    run();
  }

  createSession(tokenHash: string, raastoId: string, now: number, expiresAt: number): void {
    this.db
      .prepare(
        'INSERT INTO sessions (token_hash, raasto_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .run(tokenHash, raastoId, now, expiresAt);
  }

  getSession(tokenHash: string): SessionRecord | null {
    const row = this.db
      .prepare('SELECT raasto_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { raasto_id: string; expires_at: number } | undefined;
    return row ? { raastoId: row.raasto_id, expiresAt: row.expires_at } : null;
  }

  touchSession(tokenHash: string, expiresAt: number): void {
    this.db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(expiresAt, tokenHash);
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteSessionsFor(raastoId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE raasto_id = ?').run(raastoId);
  }

  pruneSessions(now: number): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  }

  touch(raastoId: string, now: number): void {
    this.db
      .prepare('UPDATE raastos SET last_activity_at = ? WHERE id = ?')
      .run(now, raastoId);
  }

  /** Ensures the raasto row exists, bumps seq/activity, and returns the new seq. */
  private bumpRaasto(raastoId: string, now: number, addedBytes: number): number {
    this.db
      .prepare(
        'INSERT INTO raastos (id, created_at, last_activity_at, total_bytes, seq) VALUES (?, ?, ?, 0, 0) ON CONFLICT(id) DO NOTHING',
      )
      .run(raastoId, now, now);
    const row = this.db
      .prepare(
        'UPDATE raastos SET seq = seq + 1, last_activity_at = ?, total_bytes = MAX(0, total_bytes + ?) WHERE id = ? RETURNING seq',
      )
      .get(now, addedBytes, raastoId) as { seq: number };
    return row.seq;
  }

  createInlineItem(
    raastoId: string,
    input: NewInlineItem,
    now: number,
    caps?: StoreCaps,
  ): { item: Item; seq: number } {
    const create = this.db.transaction(() => {
      // Route-level checks fail fast, but only a check inside the transaction
      // holds when several requests race past them together.
      if (caps && this.countItems(raastoId) >= caps.maxItems) {
        throw new StoreLimitError('ITEM_LIMIT_REACHED');
      }
      const seq = this.bumpRaasto(raastoId, now, 0);
      const id = nanoid(12);
      this.db
        .prepare(
          `INSERT INTO items (id, raasto_id, type, group_id, name, mime, size, content, meta, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          raastoId,
          input.type,
          input.name,
          input.content.length,
          input.content,
          JSON.stringify(input.meta),
          now,
          now,
        );
      return { item: this.getItem(raastoId, id)!, seq };
    });
    return create();
  }

  createFileItem(
    raastoId: string,
    input: NewFileItem,
    now: number,
    caps?: StoreCaps,
  ): { item: Item; seq: number } {
    const create = this.db.transaction(() => {
      if (caps) {
        if (this.countItems(raastoId) >= caps.maxItems) {
          throw new StoreLimitError('ITEM_LIMIT_REACHED');
        }
        const total = this.getRaasto(raastoId)?.totalBytes ?? 0;
        if (total + input.size > caps.maxTotalBytes) {
          throw new StoreLimitError('RAASTO_QUOTA_EXCEEDED');
        }
      }
      const seq = this.bumpRaasto(raastoId, now, input.size);
      this.db
        .prepare(
          `INSERT INTO items (id, raasto_id, type, group_id, name, mime, size, content, meta, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(
          input.id,
          raastoId,
          input.type,
          input.groupId,
          input.name,
          input.mime,
          input.size,
          JSON.stringify(input.meta),
          now,
          now,
        );
      return { item: this.getItem(raastoId, input.id)!, seq };
    });
    return create();
  }

  /** Merges a meta patch into an item and bumps the seq (for SSE). */
  mergeItemMeta(
    raastoId: string,
    itemId: string,
    patch: Partial<ItemMeta>,
    now: number,
  ): { item: Item; seq: number } | null {
    const merge = this.db.transaction(() => {
      const existing = this.getItem(raastoId, itemId);
      if (!existing) return null;
      const meta = { ...existing.meta, ...patch };
      this.db
        .prepare('UPDATE items SET meta = ?, updated_at = ? WHERE raasto_id = ? AND id = ?')
        .run(JSON.stringify(meta), now, raastoId, itemId);
      const seq = this.bumpRaasto(raastoId, now, 0);
      return { item: this.getItem(raastoId, itemId)!, seq };
    });
    return merge();
  }

  updateInlineItem(
    raastoId: string,
    itemId: string,
    input: { type: 'text' | 'link'; content: string; name?: string | null; meta: ItemMeta },
    now: number,
  ): { item: Item; seq: number } | null {
    const update = this.db.transaction(() => {
      const existing = this.getItem(raastoId, itemId);
      if (!existing) return null;
      const seq = this.bumpRaasto(raastoId, now, 0);
      this.db
        .prepare(
          'UPDATE items SET type = ?, content = ?, size = ?, name = ?, meta = ?, updated_at = ? WHERE id = ?',
        )
        .run(
          input.type,
          input.content,
          input.content.length,
          input.name === undefined ? existing.name : input.name,
          JSON.stringify(input.meta),
          now,
          itemId,
        );
      return { item: this.getItem(raastoId, itemId)!, seq };
    });
    return update();
  }

  deleteItem(raastoId: string, itemId: string, now: number): { item: Item; seq: number } | null {
    const del = this.db.transaction(() => {
      const existing = this.getItem(raastoId, itemId);
      if (!existing) return null;
      const blobBytes = existing.type === 'file' || existing.type === 'image' ? existing.size : 0;
      this.db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
      const seq = this.bumpRaasto(raastoId, now, -blobBytes);
      return { item: existing, seq };
    });
    return del();
  }

  clearItems(raastoId: string, now: number): { seq: number } | null {
    const clear = this.db.transaction(() => {
      if (!this.getRaasto(raastoId)) return null;
      this.db.prepare('DELETE FROM items WHERE raasto_id = ?').run(raastoId);
      this.db.prepare('UPDATE raastos SET total_bytes = 0 WHERE id = ?').run(raastoId);
      const seq = this.bumpRaasto(raastoId, now, 0);
      return { seq };
    });
    return clear();
  }

  listExpiredRaastos(cutoff: number): string[] {
    const rows = this.db
      .prepare('SELECT id FROM raastos WHERE last_activity_at < ?')
      .all(cutoff) as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }

  deleteRaasto(raastoId: string): void {
    this.db.prepare('DELETE FROM raastos WHERE id = ?').run(raastoId);
  }
}
