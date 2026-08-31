import type { FastifyInstance } from 'fastify';
import { PEER_ID_REGEX, PEER_LABEL_MAX, type PeerInfo } from '@raasto/shared';
import type { AppDeps } from '../app.js';
import type { SseSubscriber } from '../lib/sse-hub.js';
import { requireRaastoName } from '../lib/names.js';
import { requireAccess } from '../lib/claims.js';

/**
 * A connection becomes a direct-transfer peer by naming itself on the query
 * string. Both parts are client-supplied and untrusted: the id only has to be
 * unguessable and well-formed, and the label is shown to the other device, so
 * it is length-capped and stripped of anything that isn't printable.
 */
function readPeer(query: unknown): PeerInfo | undefined {
  const q = query as { peer?: unknown; label?: unknown } | undefined;
  const id = typeof q?.peer === 'string' ? q.peer : '';
  if (!PEER_ID_REGEX.test(id)) return undefined;
  const raw = typeof q?.label === 'string' ? q.label : '';
  const label =
    // eslint-disable-next-line no-control-regex
    raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, PEER_LABEL_MAX) || 'A device';
  return { id, label };
}

export function eventRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, hub, config } = deps;

  // Subscribing to a raasto that doesn't exist yet is deliberate: an empty
  // raasto open on one device must light up when another device adds the
  // first item.
  app.get('/api/raastos/:name/events', (req, reply) => {
    const name = requireRaastoName(req);
    requireAccess(req, store, name);
    reply.hijack();

    const socket = req.raw.socket;
    socket.setTimeout(0);
    socket.setNoDelay(true);
    // a short probe delay so the kernel notices silently-dropped mobile
    // connections in seconds rather than minutes
    socket.setKeepAlive(true, 15_000);

    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });
    reply.raw.write('retry: 2000\n\n');
    const seq = store.getRaasto(name)?.seq ?? 0;
    reply.raw.write(`event: connected\ndata: ${JSON.stringify({ seq })}\n\n`);

    const peer = config.p2pEnabled ? readPeer(req.query) : undefined;
    const subscriber: SseSubscriber = {
      write: (chunk) => reply.raw.write(chunk),
      end: () => reply.raw.end(),
      peer,
    };

    if (peer) {
      // A reconnect replaces its predecessor: the same tab re-registering
      // its id means the old connection is dead, whatever its socket claims.
      // (This also means a duplicate id can only take over visibly — the
      // first holder gets disconnected — never listen in alongside.)
      hub.dropPeer(name, peer.id);
      // the newcomer learns who is already here before anyone learns about it,
      // so the two sides never both think they are the only device
      const existing = hub.peers(name);
      reply.raw.write(
        `event: peer:list\ndata: ${JSON.stringify({ peers: existing, self: peer.id })}\n\n`,
      );
      hub.publishExcept(name, subscriber, 'peer:joined', { peer });
    }

    const unsubscribe = hub.subscribe(name, subscriber);
    req.raw.on('close', () => {
      unsubscribe();
      // read from the subscriber, not the closure: dropPeer clears it when
      // this connection was replaced, and then there is no departure to announce
      if (subscriber.peer) hub.publish(name, 'peer:left', { id: subscriber.peer.id });
    });
  });
}
