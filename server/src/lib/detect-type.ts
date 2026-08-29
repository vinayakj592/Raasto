import path from 'node:path';
import { fileTypeFromFile } from 'file-type';
import { lookup } from 'mrmime';

export interface DetectedMime {
  mime: string;
  /**
   * True when the mime came from magic-byte sniffing or the file extension.
   * Only trusted mimes may qualify for inline Content-Disposition — the
   * client-supplied hint must never influence that decision.
   */
  trusted: boolean;
}

export async function detectMime(
  filePath: string,
  filename: string | null,
  clientMime: string | null,
): Promise<DetectedMime> {
  try {
    const sniffed = await fileTypeFromFile(filePath);
    if (sniffed) return { mime: sniffed.mime, trusted: true };
  } catch {
    // unreadable file falls through to weaker signals
  }
  if (filename) {
    const byExt = lookup(path.extname(filename));
    if (byExt) return { mime: byExt, trusted: true };
  }
  if (clientMime && /^[\w.+-]+\/[\w.+-]+$/.test(clientMime)) {
    return { mime: clientMime, trusted: false };
  }
  return { mime: 'application/octet-stream', trusted: false };
}

export function classify(mime: string): 'image' | 'file' {
  // SVG can carry script, so blobs re-serve it as text/plain — where an
  // image card's <img> would just render broken. It travels as a file.
  if (mime === 'image/svg+xml') return 'file';
  return mime.startsWith('image/') ? 'image' : 'file';
}

export function isTextMime(mime: string): boolean {
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/x-sh' ||
    mime.endsWith('+json') ||
    mime.endsWith('+xml')
  );
}
