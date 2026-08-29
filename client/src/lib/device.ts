import { PEER_LABEL_MAX } from '@raasto/shared';

const KEY = 'raasto.peer-id';

/**
 * One id per tab-session. sessionStorage rather than localStorage on purpose:
 * two tabs on the same device are two peers, and a peer id that outlived the
 * tab would leave ghosts in everyone else's device list.
 */
export function peerId(): string {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return saved;
  } catch {
    // private mode: fall through and use a fresh id each render cycle
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(KEY, id);
  } catch {
    // not persisting is survivable; the id just changes on reload
  }
  return id;
}

/**
 * What the other device calls this one. There is no reliable device-name API
 * in a browser, so this is a best guess from the platform and engine — enough
 * to tell "the phone" from "the laptop", which is all the UI needs.
 */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const platform =
    /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Macintosh/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'Chromebook'
    : /Linux/.test(ua) ? 'Linux'
    : 'Device';

  // order matters: every one of these also says "Safari" or "Chrome"
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : '';

  return `${platform}${browser ? ` · ${browser}` : ''}`.slice(0, PEER_LABEL_MAX);
}
