import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Link previews mean the server fetches user-supplied URLs — an SSRF
 * surface. The guard: http(s) on default ports only, DNS resolved once and
 * pinned (the socket connects to the validated IP while TLS/Host still use
 * the hostname), every resolved address must be public, redirects re-run
 * the whole check, and reads are size- and time-capped.
 */

const MAX_REDIRECTS = 3;
const HTML_BYTE_CAP = 512 * 1024;
export const ICON_BYTE_CAP = 128 * 1024;
/** Inactivity timeout per request — resets on every byte. */
const TIMEOUT_MS = 6000;
/** Wall-clock budget for the whole fetch, dribbling servers included. */
const TOTAL_DEADLINE_MS = 10_000;

/**
 * Expands an IPv6 literal to eight numeric hextets, or null when malformed.
 * Handles `::` compression, an embedded IPv4 tail, and zone indexes.
 * String-prefix checks are not enough here: `::ffff:7f00:1` is 127.0.0.1
 * spelled in hex, and this function is a security boundary.
 */
function expandIpv6(raw: string): number[] | null {
  let ip = raw.toLowerCase();
  const zone = ip.indexOf('%');
  if (zone !== -1) ip = ip.slice(0, zone);
  let tail: number[] = [];
  const v4 = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) {
    if (!net.isIPv4(v4[2]!)) return null;
    const b = v4[2]!.split('.').map(Number);
    tail = [(b[0]! << 8) | b[1]!, (b[2]! << 8) | b[3]!];
    ip = v4[1]!.replace(/:$/, '');
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parse = (s: string): number[] | null => {
    if (s === '') return [];
    const out: number[] = [];
    for (const h of s.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
      out.push(parseInt(h, 16));
    }
    return out;
  };
  const head = parse(halves[0]!);
  if (!head) return null;
  if (halves.length === 1) {
    const all = [...head, ...tail];
    return all.length === 8 ? all : null;
  }
  const rest = parse(halves[1]!);
  if (!rest) return null;
  const lower = [...rest, ...tail];
  const missing = 8 - head.length - lower.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...lower];
}

function hextetsToV4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b! >= 64 && b! <= 127) || // CGNAT
      (a === 169 && b === 254) || // link-local / cloud metadata
      (a === 172 && b! >= 16 && b! <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224 // multicast + reserved
    );
  }
  const hex = expandIpv6(ip);
  if (!hex) return true; // unparseable: fail closed
  const [h0, h1, h2, h3, h4, h5, h6, h7] = hex as [
    number, number, number, number, number, number, number, number,
  ];
  // v4-mapped ::ffff:0:0/96 and NAT64 64:ff9b::/96 wrap an IPv4 decision
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isPrivateIp(hextetsToV4(h6, h7));
  }
  if (h0 === 0x64 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return isPrivateIp(hextetsToV4(h6, h7));
  }
  // unspecified :: and loopback ::1
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 === 0 && h7 <= 1) {
    return true;
  }
  return (
    (h0 & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (h0 & 0xfe00) === 0xfc00 || // unique-local fc00::/7
    (h0 & 0xff00) === 0xff00 // multicast ff00::/8
  );
}

async function resolvePublicIp(host: string): Promise<string> {
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('private address');
    return host;
  }
  const addrs = await dns.lookup(host, { all: true, verbatim: true });
  if (addrs.length === 0) throw new Error('unresolvable');
  for (const a of addrs) {
    if (isPrivateIp(a.address)) throw new Error('private address');
  }
  return addrs[0]!.address;
}

interface FetchedDoc {
  finalUrl: URL;
  contentType: string;
  body: Buffer;
}

/** GET with the SSRF guard applied to the URL and to every redirect hop. */
export async function guardedGet(rawUrl: string, byteCap: number): Promise<FetchedDoc> {
  let url = new URL(rawUrl);
  // The inactivity timeout alone lets a server dribble one byte every few
  // seconds and hold the socket for as long as it likes; the deadline caps
  // the whole fetch, redirects and body included.
  const deadline = Date.now() + TOTAL_DEADLINE_MS;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
    if (url.port !== '' && url.port !== '80' && url.port !== '443') throw new Error('port');
    if (url.username || url.password) throw new Error('credentials in url');
    const ip = await resolvePublicIp(url.hostname);
    const secure = url.protocol === 'https:';

    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('deadline');
    let request!: http.ClientRequest;
    const killer = setTimeout(() => request.destroy(new Error('deadline')), remaining);
    try {
      const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
        request = (secure ? https : http).request(
          {
            host: ip, // pinned: the socket goes to the address we validated
            servername: secure ? url.hostname : undefined,
            port: url.port || (secure ? 443 : 80),
            path: url.pathname + url.search,
            method: 'GET',
            timeout: TIMEOUT_MS,
            headers: {
              Host: url.hostname,
              'User-Agent': 'Raasto/1.0 (+self-hosted link preview)',
              Accept: 'text/html,image/*;q=0.9,*/*;q=0.5',
              'Accept-Language': 'en',
            },
          },
          resolve,
        );
        request.on('timeout', () => request.destroy(new Error('timeout')));
        request.on('error', reject);
        request.end();
      });

      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        url = new URL(res.headers.location, url);
        continue;
      }
      if (status !== 200) {
        res.resume();
        throw new Error(`status ${status}`);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      const body = await new Promise<Buffer>((resolve, reject) => {
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          chunks.push(chunk);
          if (size >= byteCap) {
            res.destroy();
            resolve(Buffer.concat(chunks).subarray(0, byteCap));
          }
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
        // the killer destroys the socket mid-body: 'close' without 'end'
        res.on('close', () => reject(new Error('deadline')));
      });
      return {
        finalUrl: url,
        contentType: String(res.headers['content-type'] ?? ''),
        body,
      };
    } finally {
      clearTimeout(killer);
    }
  }
  throw new Error('too many redirects');
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: ' ',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+|#39);/g, (m, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const code = parseInt(name.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    if (name.startsWith('#')) {
      const code = parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[name] ?? m;
  });
}

export function extractTitle(html: string): string | null {
  const og = /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html);
  const tag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const raw = og?.[1] ?? tag?.[1];
  if (!raw) return null;
  const title = decodeEntities(raw).replace(/\s+/g, ' ').trim().slice(0, 200);
  return title || null;
}

export function pickIconUrl(html: string, base: URL): string {
  const links = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of links) {
    const rel = /rel=["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? '';
    if (!/(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/.test(rel)) continue;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) continue;
    try {
      return new URL(decodeEntities(href), base).href;
    } catch {
      // malformed href; keep looking
    }
  }
  return new URL('/favicon.ico', base).href;
}

export interface LinkMeta {
  title: string | null;
  icon: { data: Buffer; mime: string } | null;
}

const ICON_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon']);

/** Best-effort: any failure returns what was gathered so far. */
export async function fetchLinkMeta(rawUrl: string): Promise<LinkMeta> {
  let title: string | null = null;
  let icon: LinkMeta['icon'] = null;
  try {
    const page = await guardedGet(rawUrl, HTML_BYTE_CAP);
    if (!page.contentType.includes('text/html')) return { title, icon };
    const html = page.body.toString('utf8');
    title = extractTitle(html);
    try {
      const iconUrl = pickIconUrl(html, page.finalUrl);
      const res = await guardedGet(iconUrl, ICON_BYTE_CAP);
      const { fileTypeFromBuffer } = await import('file-type');
      const sniffed = await fileTypeFromBuffer(res.body);
      if (sniffed && ICON_MIMES.has(sniffed.mime) && res.body.length > 0) {
        icon = { data: res.body, mime: sniffed.mime };
      }
    } catch {
      // no icon is fine
    }
  } catch {
    // unreachable, private, non-html, oversized — the card keeps its host
  }
  return { title, icon };
}
