import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';
import type { RaastoRecord, Store } from '../store.js';

/**
 * Claimed addresses: a six-digit PIN gates access, verified server-side.
 * The PIN is stored as scrypt(pin, salt); a successful unlock mints a random
 * session token delivered as an HttpOnly cookie (EventSource and <img> can't
 * send headers, but they send cookies). The cookie name embeds the raasto so
 * one browser can hold sessions for several raastos at once.
 */

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SCRYPT_N = 16384;
const KEY_LEN = 32;

// The async form runs on the libuv threadpool: a scrypt call takes tens of
// milliseconds, and the sync variant would hand any PIN endpoint a way to
// stall the event loop — and with it SSE and uploads — for everyone.
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
  options: { N: number },
) => Promise<Buffer>;

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = (await scryptAsync(pin, salt, KEY_LEN, { N: SCRYPT_N })).toString('hex');
  return `s1$${salt}$${key}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [scheme, salt, key] = stored.split('$');
  if (scheme !== 's1' || !salt || !key) return false;
  const derived = await scryptAsync(pin, salt, KEY_LEN, { N: SCRYPT_N });
  const expected = Buffer.from(key, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function cookieName(raastoId: string): string {
  return `rs_${raastoId}`;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readSessionToken(req: FastifyRequest, raastoId: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const wanted = cookieName(raastoId);
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === wanted) return part.slice(eq + 1).trim();
  }
  return null;
}

export function issueSession(
  reply: FastifyReply,
  store: Store,
  raastoId: string,
  secure: boolean,
  now = Date.now(),
): void {
  const token = randomBytes(32).toString('hex');
  store.createSession(hashToken(token), raastoId, now, now + SESSION_TTL_MS);
  setSessionCookie(reply, raastoId, token, SESSION_TTL_MS, secure);
}

export function clearSessionCookie(reply: FastifyReply, raastoId: string, secure: boolean): void {
  setSessionCookie(reply, raastoId, '', 0, secure);
}

function setSessionCookie(
  reply: FastifyReply,
  raastoId: string,
  value: string,
  maxAgeMs: number,
  secure: boolean,
): void {
  const attrs = [
    `${cookieName(raastoId)}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    // ALLOW_PLAIN_HTTP deployments aside, the token must never ride cleartext
    ...(secure ? ['Secure'] : []),
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  const prev = reply.getHeader('set-cookie');
  const next = attrs.join('; ');
  reply.header(
    'set-cookie',
    prev === undefined ? next : ([] as string[]).concat(prev as string | string[], next),
  );
}

/** True when the request holds a live session for this raasto (sliding TTL). */
export function hasSession(
  req: FastifyRequest,
  store: Store,
  raastoId: string,
  now = Date.now(),
): boolean {
  const token = readSessionToken(req, raastoId);
  if (!token) return false;
  const session = store.getSession(hashToken(token));
  if (!session || session.raastoId !== raastoId || session.expiresAt <= now) return false;
  // slide the expiry, at most once an hour, so active use never logs out
  if (session.expiresAt - now < SESSION_TTL_MS - 60 * 60 * 1000) {
    store.touchSession(hashToken(token), now + SESSION_TTL_MS);
  }
  return true;
}

export function revokeSession(req: FastifyRequest, store: Store, raastoId: string): void {
  const token = readSessionToken(req, raastoId);
  if (token) store.deleteSession(hashToken(token));
}

/** Gate for every content route: claimed raastos need a live session. */
export function requireAccess(
  req: FastifyRequest,
  store: Store,
  raastoId: string,
): RaastoRecord | null {
  const raasto = store.getRaasto(raastoId);
  if (raasto?.pinHash && !hasSession(req, store, raastoId)) {
    throw new ApiError(401, 'LOCKED', 'This raasto is locked.');
  }
  return raasto;
}
