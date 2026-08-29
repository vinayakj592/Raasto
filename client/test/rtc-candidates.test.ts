import { describe, expect, it } from 'vitest';
import { derivedCandidate, isLanAddress } from '../src/lib/rtc.js';

const mdns = (host: string, port = 55989) => ({
  candidate: `candidate:842163049 1 udp 2122260223 ${host} ${port} typ host generation 0 ufrag Xk3p network-cost 999`,
  sdpMid: '0',
  sdpMLineIndex: 0,
});

describe('isLanAddress', () => {
  it('knows the private ranges', () => {
    for (const ip of ['192.168.1.71', '10.0.0.4', '172.16.0.1', '172.31.255.254', '169.254.1.1']) {
      expect(isLanAddress(ip), ip).toBe(true);
    }
    for (const ip of ['fd12::1', 'fe80::1ff:fe23:4567:890a']) {
      expect(isLanAddress(ip), ip).toBe(true);
    }
  });

  it('rejects public addresses and the near-misses', () => {
    // 172.15 and 172.32 sit just outside the private block
    for (const ip of ['122.162.148.28', '8.8.8.8', '172.15.0.1', '172.32.0.1', '2401:4900::1']) {
      expect(isLanAddress(ip), ip).toBe(false);
    }
  });
});

describe('derivedCandidate', () => {
  it('swaps the mDNS name for the address the server saw, keeping the port', () => {
    const out = derivedCandidate(mdns('371e9ddf-dd22-4142-b8aa-25ff86ebe495.local'), '192.168.1.50');
    expect(out?.candidate).toBe(
      'candidate:842163049 1 udp 2122260223 192.168.1.50 55989 typ host generation 0 ufrag Xk3p network-cost 999',
    );
    // everything else about the candidate is carried through untouched
    expect(out?.sdpMid).toBe('0');
    expect(out?.sdpMLineIndex).toBe(0);
  });

  it('only rewrites host candidates hidden behind mDNS', () => {
    // already a real address: nothing to recover
    expect(derivedCandidate(mdns('192.168.1.50'), '192.168.1.50')).toBeNull();
    // reflexive and relay candidates already carry routable addresses
    const srflx = {
      candidate:
        'candidate:842163049 1 udp 1686052607 122.162.148.28 9722 typ srflx raddr 0.0.0.0 rport 0',
    };
    expect(derivedCandidate(srflx, '192.168.1.50')).toBeNull();
  });

  it('does nothing without a usable local address to offer', () => {
    const c = mdns('371e9ddf.local');
    expect(derivedCandidate(c, undefined)).toBeNull();
    // a public address here is the router's, which srflx already covers
    expect(derivedCandidate(c, '122.162.148.28')).toBeNull();
  });

  it('ignores malformed candidate lines rather than throwing', () => {
    expect(derivedCandidate({ candidate: '' }, '192.168.1.50')).toBeNull();
    expect(derivedCandidate({ candidate: 'candidate:1 1 udp' }, '192.168.1.50')).toBeNull();
  });
});
