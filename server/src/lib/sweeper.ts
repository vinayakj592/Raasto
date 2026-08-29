import type { FastifyBaseLogger } from 'fastify';
import type { Store } from '../store.js';
import type { ActivityToucher } from './touch.js';
import type { BlobStore } from './blobs.js';
import type { SseHub } from './sse-hub.js';

const TMP_MAX_AGE_MS = 60 * 60 * 1000;

export interface SweeperDeps {
  store: Store;
  blobs: BlobStore;
  hub: SseHub;
  retentionHours: number;
  toucher?: ActivityToucher;
  log?: FastifyBaseLogger;
}

export async function sweepOnce(deps: SweeperDeps, now = Date.now()): Promise<number> {
  const cutoff = now - deps.retentionHours * 60 * 60 * 1000;
  const expired = deps.store.listExpiredRaastos(cutoff);
  for (const raastoId of expired) {
    deps.hub.publish(raastoId, 'raasto:expired', {});
    deps.hub.closeRaasto(raastoId);
    deps.store.deleteRaasto(raastoId);
    deps.toucher?.forget(raastoId);
    await deps.blobs.deleteRaastoDir(raastoId);
    deps.log?.info({ raastoId }, 'expired raasto removed');
  }
  deps.store.pruneSessions(now);
  await deps.blobs.sweepTmp(TMP_MAX_AGE_MS, now);
  // A blob dir can outlive its DB row: a crash between finalize and insert,
  // or an icon written after its item was deleted. With no row it is invisible
  // to the expiry pass above, so it would sit on disk forever. The age guard
  // keeps a first upload's just-finalized blob safe from the race with its
  // own insert.
  for (const dir of await deps.blobs.listRaastoDirs()) {
    if (deps.store.getRaasto(dir)) continue;
    const mtime = await deps.blobs.dirMtime(dir);
    if (mtime !== null && now - mtime > TMP_MAX_AGE_MS) {
      await deps.blobs.deleteRaastoDir(dir);
      deps.log?.info({ raastoId: dir }, 'orphaned blob dir removed');
    }
  }
  return expired.length;
}

export function startSweeper(deps: SweeperDeps, intervalMinutes: number): () => void {
  const run = () => {
    sweepOnce(deps).catch((err) => deps.log?.error({ err }, 'sweep failed'));
  };
  run();
  const timer = setInterval(run, intervalMinutes * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
