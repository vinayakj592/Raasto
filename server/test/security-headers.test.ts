import { describe, expect, it } from 'vitest';
import { destroyTestApp, makeTestApp } from './helpers.js';

/**
 * The app is meant to sit behind an HTTPS reverse proxy, so helmet's
 * TLS-assuming defaults are correct by default. Self-hosters who serve it
 * directly over http:// need them off: `upgrade-insecure-requests` rewrites
 * every /assets/*.js request to https:// on a port with no TLS, and the page
 * renders blank with nothing in the console to explain it.
 */
describe('security headers', () => {
  it('assumes TLS by default', async () => {
    const ctx = await makeTestApp();
    try {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
      expect(res.headers['content-security-policy']).toContain('upgrade-insecure-requests');
      expect(res.headers['strict-transport-security']).toBeDefined();
    } finally {
      await destroyTestApp(ctx);
    }
  });

  it('drops the HTTPS assumptions when ALLOW_PLAIN_HTTP is set', async () => {
    const ctx = await makeTestApp({ allowPlainHttp: true });
    try {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
      const csp = res.headers['content-security-policy'] as string;
      expect(csp).not.toContain('upgrade-insecure-requests');
      // the directives that actually contain the origin stay put
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(res.headers['strict-transport-security']).toBeUndefined();
    } finally {
      await destroyTestApp(ctx);
    }
  });
});
