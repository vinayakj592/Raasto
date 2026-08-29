import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { extractTitle, guardedGet, isPrivateIp, pickIconUrl } from '../src/lib/linkmeta.js';

describe('isPrivateIp', () => {
  it('rejects every private, loopback, link-local, and reserved range', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.8',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254', // cloud metadata
      '0.0.0.0',
      '100.64.0.1',
      '192.0.0.170',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fd00::2',
      'fc00::1',
      'ff02::1',
      '::ffff:192.168.0.1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1', // 127.0.0.1, v4-mapped in hex
      '::ffff:a9fe:a9fe', // 169.254.169.254 (cloud metadata) in hex
      '0:0:0:0:0:0:0:1', // ::1 uncompressed
      '64:ff9b::7f00:1', // NAT64 wrapping loopback
      'fe80::1%eth0', // zone index
      'not-an-ip', // malformed input fails closed
    ]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
  });

  it('allows public addresses', () => {
    for (const ip of [
      '93.184.216.34',
      '1.1.1.1',
      '142.250.80.46',
      '2606:4700::1111',
      '::ffff:5db8:d822', // 93.184.216.34, v4-mapped in hex
      '64:ff9b::101:101', // NAT64 wrapping 1.1.1.1
      '2606:4700:0:0:0:0:0:1111', // uncompressed public
    ]) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });
});

describe('guardedGet', () => {
  it('refuses loopback targets outright', async () => {
    const srv = http.createServer((_req, res) => res.end('secret'));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as { port: number }).port;
    // even ignoring the port rule, the address itself must be rejected
    await expect(guardedGet(`http://127.0.0.1:${port}/`, 1024)).rejects.toThrow();
    await expect(guardedGet('http://localhost/', 1024)).rejects.toThrow();
    await expect(guardedGet('http://169.254.169.254/latest/meta-data/', 1024)).rejects.toThrow();
    srv.close();
  });

  it('refuses non-http schemes, odd ports, and credentialed urls', async () => {
    await expect(guardedGet('ftp://example.com/x', 1024)).rejects.toThrow();
    await expect(guardedGet('http://example.com:8080/', 1024)).rejects.toThrow();
    await expect(guardedGet('http://user:pass@example.com/', 1024)).rejects.toThrow();
  });
});

describe('extractTitle', () => {
  it('prefers og:title, falls back to <title>, decodes entities', () => {
    expect(
      extractTitle('<meta property="og:title" content="Tom &amp; Jerry"><title>x</title>'),
    ).toBe('Tom & Jerry');
    expect(extractTitle('<title>  Hello\n   World &#39;24&#x21;  </title>')).toBe(
      "Hello World '24!",
    );
    expect(extractTitle('<p>no title here</p>')).toBeNull();
  });

  it('caps absurd titles at 200 chars', () => {
    expect(extractTitle(`<title>${'x'.repeat(500)}</title>`)!.length).toBe(200);
  });
});

describe('pickIconUrl', () => {
  const base = new URL('https://example.com/docs/page');

  it('resolves relative icon hrefs against the final url', () => {
    expect(pickIconUrl('<link rel="icon" href="/fav.png">', base)).toBe(
      'https://example.com/fav.png',
    );
    expect(pickIconUrl('<link rel="shortcut icon" href="icons/a.ico">', base)).toBe(
      'https://example.com/docs/icons/a.ico',
    );
  });

  it('falls back to /favicon.ico when no link tag matches', () => {
    expect(pickIconUrl('<link rel="stylesheet" href="a.css">', base)).toBe(
      'https://example.com/favicon.ico',
    );
  });
});
