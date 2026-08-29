import { RAASTO_NAME_MAX, RAASTO_NAME_MIN, RAASTO_NAME_REGEX, RESERVED_NAMES } from './constants.js';

export function normalizeRaastoName(raw: string): string {
  return raw.trim().toLowerCase();
}

export type NameValidation = { ok: true; name: string } | { ok: false; reason: string };

export function validateRaastoName(raw: string): NameValidation {
  const name = normalizeRaastoName(raw);
  if (name.length < RAASTO_NAME_MIN) {
    return { ok: false, reason: `Use at least ${RAASTO_NAME_MIN} characters.` };
  }
  if (name.length > RAASTO_NAME_MAX) {
    return { ok: false, reason: `Use at most ${RAASTO_NAME_MAX} characters.` };
  }
  if (!RAASTO_NAME_REGEX.test(name)) {
    return { ok: false, reason: 'Use only letters, numbers, and hyphens (not at the ends).' };
  }
  if (RESERVED_NAMES.has(name)) {
    return { ok: false, reason: 'That name is reserved — try another one.' };
  }
  return { ok: true, name };
}

/**
 * Returns the URL if `text` is a single http(s) URL (a pasted link), else null.
 */
export function detectLink(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname || !url.hostname.includes('.')) return null;
  return trimmed;
}

export function linkHost(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** Claim PINs are exactly six digits. */
export const PIN_LENGTH = 6;

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{6}$/.test(pin);
}
