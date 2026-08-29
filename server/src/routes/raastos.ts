import type { FastifyInstance } from 'fastify';
import type { RaastoSnapshot } from '@raasto/shared';
import type { AppDeps } from '../app.js';
import { requireRaastoName } from '../lib/names.js';
import { hasSession } from '../lib/claims.js';

export function raastoRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, toucher, config } = deps;

  app.get('/api/raastos/:name', async (req): Promise<RaastoSnapshot> => {
    const name = requireRaastoName(req);
    const raasto = store.getRaasto(name);
    const claimed = Boolean(raasto?.pinHash);
    const locked = claimed && !hasSession(req, store, name);
    if (raasto && !locked) toucher.maybeTouch(name);
    const retentionMs = config.retentionHours * 60 * 60 * 1000;
    return {
      raasto: {
        name,
        exists: raasto !== null,
        seq: locked ? 0 : (raasto?.seq ?? 0),
        expiresAt: raasto && !locked ? raasto.lastActivityAt + retentionMs : null,
        totalBytes: locked ? 0 : (raasto?.totalBytes ?? 0),
        createdAt: locked ? null : (raasto?.createdAt ?? null),
        claimed,
        locked,
      },
      items: raasto && !locked ? store.listItems(name) : [],
      limits: {
        maxFileSizeBytes: config.maxFileSizeBytes,
        maxRaastoTotalBytes: config.maxRaastoTotalBytes,
        maxTextLength: config.maxTextLength,
        maxItemsPerRaasto: config.maxItemsPerRaasto,
        retentionHours: config.retentionHours,
      },
    };
  });
}
