import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export class BlobStore {
  private readonly blobsDir: string;
  private readonly tmpDir: string;

  constructor(dataDir: string) {
    this.blobsDir = path.join(dataDir, 'blobs');
    this.tmpDir = path.join(dataDir, 'tmp');
    fs.mkdirSync(this.blobsDir, { recursive: true });
    fs.mkdirSync(this.tmpDir, { recursive: true });
  }

  newTmpPath(): string {
    return path.join(this.tmpDir, crypto.randomUUID());
  }

  blobPath(raastoId: string, itemId: string): string {
    return path.join(this.blobsDir, raastoId, itemId);
  }

  /** Proxied favicon for a link item. */
  iconPath(raastoId: string, itemId: string): string {
    return `${this.blobPath(raastoId, itemId)}.icon`;
  }

  async writeIcon(raastoId: string, itemId: string, data: Buffer): Promise<void> {
    await fsp.mkdir(path.join(this.blobsDir, raastoId), { recursive: true });
    await fsp.writeFile(this.iconPath(raastoId, itemId), data);
  }

  /** Atomically moves a fully-written temp file into its final blob location. */
  async finalize(tmpPath: string, raastoId: string, itemId: string): Promise<void> {
    const dir = path.join(this.blobsDir, raastoId);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.rename(tmpPath, path.join(dir, itemId));
  }

  async deleteItemBlob(raastoId: string, itemId: string): Promise<void> {
    await fsp.rm(this.blobPath(raastoId, itemId), { force: true });
    await fsp.rm(this.iconPath(raastoId, itemId), { force: true });
  }

  async deleteRaastoDir(raastoId: string): Promise<void> {
    await fsp.rm(path.join(this.blobsDir, raastoId), { recursive: true, force: true });
  }

  async removeTmp(tmpPath: string): Promise<void> {
    await fsp.rm(tmpPath, { force: true });
  }

  /** Names of the per-raasto blob directories currently on disk. */
  async listRaastoDirs(): Promise<string[]> {
    try {
      const entries = await fsp.readdir(this.blobsDir, { withFileTypes: true });
      return entries.filter((e) => e.isDirectory()).map((e) => e.name);
    } catch {
      return [];
    }
  }

  /** Last-modified time of a raasto's blob directory, or null if gone. */
  async dirMtime(raastoId: string): Promise<number | null> {
    try {
      return (await fsp.stat(path.join(this.blobsDir, raastoId))).mtimeMs;
    } catch {
      return null;
    }
  }

  /** Removes crash-orphaned upload temp files older than maxAgeMs. */
  async sweepTmp(maxAgeMs: number, now = Date.now()): Promise<number> {
    let removed = 0;
    let entries: string[];
    try {
      entries = await fsp.readdir(this.tmpDir);
    } catch {
      return 0;
    }
    for (const entry of entries) {
      const full = path.join(this.tmpDir, entry);
      try {
        const stat = await fsp.stat(full);
        if (now - stat.mtimeMs > maxAgeMs) {
          await fsp.rm(full, { force: true });
          removed += 1;
        }
      } catch {
        // raced with another cleanup; ignore
      }
    }
    return removed;
  }
}
