import path from 'node:path';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  clientDistDir: string | null;
  maxFileSizeBytes: number;
  maxRaastoTotalBytes: number;
  maxTextLength: number;
  maxItemsPerRaasto: number;
  retentionHours: number;
  sweepIntervalMinutes: number;
  rateLimitMax: number;
  uploadRateLimitMax: number;
  pinRateLimitMax: number;
  trustProxy: boolean;
  allowPlainHttp: boolean;
  p2pEnabled: boolean;
  stunUrls: string[];
  turnUrl: string | undefined;
  turnUsername: string | undefined;
  turnPassword: string | undefined;
  signalRateLimitMax: number;
  linkPreviews: boolean;
  logLevel: string;
}

/** Comma-separated list; an explicitly empty value means "none", not default. */
function list(env: NodeJS.ProcessEnv, key: string, fallback: string[]): string[] {
  const raw = env[key];
  if (raw === undefined) return fallback;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function num(env: NodeJS.ProcessEnv, key: string, fallback: number, min = 0): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) {
    throw new Error(`Invalid value for ${key}: "${raw}" (expected a number ≥ ${min})`);
  }
  return value;
}

function bool(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`Invalid value for ${key}: "${raw}" (expected true/false)`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: num(env, 'PORT', 3000),
    host: env.HOST || '0.0.0.0',
    dataDir: path.resolve(env.DATA_DIR || './data'),
    clientDistDir: env.CLIENT_DIST_DIR ? path.resolve(env.CLIENT_DIST_DIR) : null,
    maxFileSizeBytes: num(env, 'MAX_FILE_SIZE_MB', 100) * 1024 * 1024,
    maxRaastoTotalBytes: num(env, 'MAX_RAASTO_TOTAL_SIZE_MB', 500) * 1024 * 1024,
    maxTextLength: num(env, 'MAX_TEXT_LENGTH', 100_000),
    maxItemsPerRaasto: num(env, 'MAX_ITEMS_PER_RAASTO', 500),
    // zero would mean "expire instantly" / "sweep in a hot loop", not "off"
    retentionHours: num(env, 'RETENTION_HOURS', 72, 1),
    sweepIntervalMinutes: num(env, 'SWEEP_INTERVAL_MINUTES', 10, 1),
    rateLimitMax: num(env, 'RATE_LIMIT_MAX', 300),
    uploadRateLimitMax: num(env, 'UPLOAD_RATE_LIMIT_MAX', 60),
    pinRateLimitMax: num(env, 'PIN_RATE_LIMIT_MAX', 10),
    trustProxy: bool(env, 'TRUST_PROXY', false),
    allowPlainHttp: bool(env, 'ALLOW_PLAIN_HTTP', false),
    p2pEnabled: bool(env, 'P2P', true),
    stunUrls: list(env, 'STUN_URLS', ['stun:stun.l.google.com:19302']),
    turnUrl: env.TURN_URL || undefined,
    turnUsername: env.TURN_USERNAME || undefined,
    turnPassword: env.TURN_PASSWORD || undefined,
    // Trickle ICE is chatty — a single connection can send 30+ candidates.
    // Too tight a cap here fails the handshake, not the transfer.
    signalRateLimitMax: num(env, 'SIGNAL_RATE_LIMIT_MAX', 600),
    linkPreviews: bool(env, 'LINK_PREVIEWS', true),
    logLevel: env.LOG_LEVEL || 'info',
  };
}
