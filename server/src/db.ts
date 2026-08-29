import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const MIGRATIONS: string[] = [
  `
  CREATE TABLE raastos (
    id               TEXT PRIMARY KEY,
    created_at       INTEGER NOT NULL,
    last_activity_at INTEGER NOT NULL,
    total_bytes      INTEGER NOT NULL DEFAULT 0,
    seq              INTEGER NOT NULL DEFAULT 0,
    pin_hash         TEXT,
    claimed_at       INTEGER
  );
  CREATE TABLE items (
    id         TEXT PRIMARY KEY,
    raasto_id  TEXT NOT NULL REFERENCES raastos(id) ON DELETE CASCADE,
    type       TEXT NOT NULL CHECK (type IN ('file','image','link','text')),
    group_id   TEXT,
    name       TEXT,
    mime       TEXT,
    size       INTEGER NOT NULL DEFAULT 0,
    content    TEXT,
    meta       TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_items_raasto ON items(raasto_id, created_at DESC);
  CREATE INDEX idx_items_group ON items(raasto_id, group_id);
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    raasto_id  TEXT NOT NULL REFERENCES raastos(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_sessions_raasto ON sessions(raasto_id);
  CREATE INDEX idx_sessions_expiry ON sessions(expires_at);
  `,
];

export function openDb(dataDir: string): Database.Database {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, 'raasto.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Database.Database): void {
  let version = db.pragma('user_version', { simple: true }) as number;
  while (version < MIGRATIONS.length) {
    const apply = db.transaction(() => {
      db.exec(MIGRATIONS[version]!);
      db.pragma(`user_version = ${version + 1}`);
    });
    apply();
    version += 1;
  }
}
