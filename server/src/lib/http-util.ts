export function contentDisposition(kind: 'inline' | 'attachment', filename: string): string {
  const clean = filename.replace(/[\r\n"\\]/g, '_').slice(0, 200) || 'file';
  // eslint-disable-next-line no-control-regex
  const ascii = clean.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Parses a single-range `Range: bytes=a-b` header. Returns null when absent or
 * unsupported (multi-range), and 'invalid' when unsatisfiable for `size`.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | null | 'invalid' {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (startRaw === '' && endRaw === '') return 'invalid';
  if (startRaw === '') {
    // suffix range: last N bytes
    const suffix = Number(endRaw);
    if (suffix === 0) return 'invalid';
    const start = Math.max(0, size - suffix);
    return size === 0 ? 'invalid' : { start, end: size - 1 };
  }
  const start = Number(startRaw);
  const end = endRaw === '' ? size - 1 : Math.min(Number(endRaw), size - 1);
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}
