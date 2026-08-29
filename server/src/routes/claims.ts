import type { FastifyInstance } from 'fastify';
import { isValidPin } from '@raasto/shared';
import type { AppDeps } from '../app.js';
import { ApiError } from '../lib/errors.js';
import { requireRaastoName } from '../lib/names.js';
import {
  clearSessionCookie,
  hashPin,
  hasSession,
  issueSession,
  revokeSession,
  verifyPin,
} from '../lib/claims.js';

function pinFrom(body: unknown, key = 'pin'): string {
  const pin = (body as Record<string, unknown> | null)?.[key];
  if (!isValidPin(pin)) {
    throw new ApiError(400, 'INVALID_REQUEST', 'The PIN must be exactly six digits.');
  }
  return pin;
}

export function claimRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, hub, config } = deps;
  const secure = !config.allowPlainHttp;
  // A six-digit PIN is the whole lock. The global limit is tuned for browsing,
  // not guessing — these routes get their own, tight enough that brute force
  // is hopeless and each scrypt call stays rare.
  const pinLimited = {
    config: { rateLimit: { max: config.pinRateLimitMax, timeWindow: '1 minute' } },
  };

  /** Claim this address: set a PIN and start an unlocked session. */
  app.post('/api/raastos/:name/claim', pinLimited, async (req, reply) => {
    const name = requireRaastoName(req);
    const pin = pinFrom(req.body);
    if (store.getRaasto(name)?.pinHash) {
      throw new ApiError(409, 'ALREADY_CLAIMED', 'This raasto is already claimed.');
    }
    const now = Date.now();
    const pinHash = await hashPin(pin);
    store.ensureRaasto(name, now);
    store.setClaim(name, pinHash, now);
    issueSession(reply, store, name, secure, now);
    // Anyone already streaming events was reading an unclaimed raasto. Drop
    // them: reconnecting re-runs the access check against the new lock.
    hub.closeRaasto(name);
    return { ok: true };
  });

  /** Trade the PIN for a session cookie. */
  app.post('/api/raastos/:name/unlock', pinLimited, async (req, reply) => {
    const name = requireRaastoName(req);
    const pin = pinFrom(req.body);
    const raasto = store.getRaasto(name);
    if (!raasto?.pinHash) {
      throw new ApiError(409, 'NOT_CLAIMED', 'This raasto is not claimed.');
    }
    if (!(await verifyPin(pin, raasto.pinHash))) {
      throw new ApiError(401, 'PIN_INVALID', 'That PIN is not right.');
    }
    issueSession(reply, store, name, secure);
    return { ok: true };
  });

  /** Drop this browser's session — back to the lock screen. */
  app.post('/api/raastos/:name/lock', async (req, reply) => {
    const name = requireRaastoName(req);
    revokeSession(req, store, name);
    clearSessionCookie(reply, name, secure);
    return { ok: true };
  });

  /** Change the PIN (needs the current one); other sessions are revoked. */
  app.post('/api/raastos/:name/pin', pinLimited, async (req, reply) => {
    const name = requireRaastoName(req);
    const pin = pinFrom(req.body);
    const newPin = pinFrom(req.body, 'newPin');
    const raasto = store.getRaasto(name);
    if (!raasto?.pinHash) {
      throw new ApiError(409, 'NOT_CLAIMED', 'This raasto is not claimed.');
    }
    if (!hasSession(req, store, name) || !(await verifyPin(pin, raasto.pinHash))) {
      throw new ApiError(401, 'PIN_INVALID', 'That PIN is not right.');
    }
    const now = Date.now();
    store.deleteSessionsFor(name);
    store.setClaim(name, await hashPin(newPin), now);
    issueSession(reply, store, name, secure, now);
    // "Revoked" must mean revoked for live streams too, not just new requests.
    // Everyone reconnects; only holders of the fresh session get back in.
    hub.closeRaasto(name);
    return { ok: true };
  });

  /** Release the claim: the address unlocks for everyone, items stay. */
  app.delete('/api/raastos/:name/claim', pinLimited, async (req, reply) => {
    const name = requireRaastoName(req);
    const pin = pinFrom(req.body);
    const raasto = store.getRaasto(name);
    if (!raasto?.pinHash) {
      throw new ApiError(409, 'NOT_CLAIMED', 'This raasto is not claimed.');
    }
    if (!(await verifyPin(pin, raasto.pinHash))) {
      throw new ApiError(401, 'PIN_INVALID', 'That PIN is not right.');
    }
    store.clearClaim(name);
    clearSessionCookie(reply, name, secure);
    return { ok: true };
  });
}
