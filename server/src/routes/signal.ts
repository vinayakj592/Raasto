import type { FastifyInstance } from 'fastify';
import {
  MAX_SIGNAL_BYTES,
  PEER_ID_REGEX,
  type IceConfig,
  type SignalEnvelope,
  type SignalKind,
} from '@raasto/shared';
import type { AppDeps } from '../app.js';
import { requireRaastoName } from '../lib/names.js';
import { requireAccess } from '../lib/claims.js';
import { ApiError } from '../lib/errors.js';

const KINDS: ReadonlySet<string> = new Set<SignalKind>(['offer', 'answer', 'ice', 'bye']);

/**
 * The whole server-side of peer-to-peer: hand two connections each other's
 * SDP and ICE candidates, and say which STUN/TURN servers to use. Not one
 * byte of a transfer passes through here — that is the entire point.
 */
export function signalRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, hub, config } = deps;

  app.get('/api/ice', (): IceConfig => {
    const iceServers: IceConfig['iceServers'] = [];
    if (config.stunUrls.length > 0) iceServers.push({ urls: config.stunUrls });
    if (config.turnUrl) {
      iceServers.push({
        urls: config.turnUrl,
        username: config.turnUsername,
        credential: config.turnPassword,
      });
    }
    return { iceServers, enabled: config.p2pEnabled };
  });

  app.post('/api/raastos/:name/signal', {
    config: { rateLimit: { max: config.signalRateLimitMax, timeWindow: '1 minute' } },
    handler: (req) => {
      const name = requireRaastoName(req);
      requireAccess(req, store, name);
      if (!config.p2pEnabled) throw new ApiError(404, 'NOT_FOUND', 'Direct transfer is disabled.');

      const body = req.body as Partial<SignalEnvelope> | undefined;
      const from = typeof body?.from === 'string' ? body.from : '';
      const to = typeof body?.to === 'string' ? body.to : '';
      const kind = typeof body?.kind === 'string' ? body.kind : '';

      if (!PEER_ID_REGEX.test(from) || !PEER_ID_REGEX.test(to) || !KINDS.has(kind)) {
        throw new ApiError(400, 'INVALID_REQUEST', 'Malformed signal.');
      }
      // The relay must never become a data path. A well-formed offer is a few
      // KB; anything approaching this cap is someone testing the boundary.
      if (JSON.stringify(body?.payload ?? null).length > MAX_SIGNAL_BYTES) {
        throw new ApiError(400, 'INVALID_REQUEST', 'Signal payload too large.');
      }

      // `from` is asserted, not verified: anyone holding the raasto URL can
      // already read and write its contents, so spoofing a peer id inside it
      // gains nothing that access does not already give. It stays untrusted
      // input — the recipient decides whether to answer.
      const envelope: SignalEnvelope = {
        from,
        to,
        kind: kind as SignalKind,
        payload: body?.payload,
        // observed, not claimed — the body has no say in this
        fromIp: req.ip,
      };
      const delivered = hub.sendToPeer(name, to, 'peer:signal', envelope);
      if (!delivered) throw new ApiError(404, 'PEER_NOT_FOUND', 'That device is no longer here.');
      return { delivered: true };
    },
  });

  /**
   * Presence goodbye, sent via navigator.sendBeacon as a tab closes — the
   * one moment an SSE close event cannot be relied on. Without it a closed
   * tab haunts everyone's device list until the dead socket times out.
   */
  app.post('/api/raastos/:name/peers/:id/leave', (req) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    const { id } = req.params as { id: string };
    if (!PEER_ID_REGEX.test(id)) {
      throw new ApiError(400, 'INVALID_REQUEST', 'Malformed peer id.');
    }
    hub.dropPeer(name, id);
    hub.publish(name, 'peer:left', { id });
    return { ok: true };
  });
}
