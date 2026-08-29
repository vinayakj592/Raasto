export const RAASTO_NAME_MIN = 2;
export const RAASTO_NAME_MAX = 64;

export const RAASTO_NAME_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export const RESERVED_NAMES = new Set([
  'api',
  'assets',
  'static',
  'health',
  'admin',
  'www',
  'app',
  'index',
  'home',
  'about',
  'docs',
  'blog',
  'help',
  'terms',
  'privacy',
  'login',
  'signup',
  'settings',
  'new',
  'favicon',
  'robots',
  'manifest',
]);

// Mimes that may be served with Content-Disposition: inline. Everything else
// (notably text/html and image/svg+xml) is forced to download — this is a
// security boundary, since blobs are served from the app origin.
export const INLINE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/plain',
]);

export function isInlineMime(mime: string): boolean {
  return INLINE_MIMES.has(mime) || mime.startsWith('audio/');
}

// Preview limits: how much text the client will fetch/highlight for previews.
export const TEXT_PREVIEW_FETCH_BYTES = 256 * 1024;
export const TEXT_HIGHLIGHT_MAX_BYTES = 100 * 1024;
export const TEXT_HIGHLIGHT_MAX_LINES = 5000;

// Signalling: SDP offers run a few KB, ICE candidates a few hundred bytes.
// The cap is generous enough for video-heavy SDP and small enough that the
// relay can never be used to move real data through the server.
export const MAX_SIGNAL_BYTES = 64 * 1024;

// Peer ids are opaque and client-generated; labels are shown in the UI.
export const PEER_ID_REGEX = /^[A-Za-z0-9_-]{8,64}$/;
export const PEER_LABEL_MAX = 40;
