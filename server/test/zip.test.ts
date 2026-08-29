import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { destroyTestApp, makeTestApp, multipartPayload, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  ctx = await makeTestApp();
});

afterEach(async () => {
  await destroyTestApp(ctx);
});

describe('group zip', () => {
  it('streams a zip containing every group member', async () => {
    for (const name of ['a.txt', 'b.txt', 'a.txt']) {
      const { payload, headers } = multipartPayload(
        [{ filename: name, contentType: 'text/plain', data: `contents of ${name}` }],
        { groupId: 'grp_zip1' },
      );
      await ctx.app.inject({ method: 'POST', url: '/api/raastos/zz/items', payload, headers });
    }
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/zz/groups/grp_zip1/zip',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toContain('raasto-zz-files.zip');
    // store-mode zip: signature + entry names visible in the raw bytes
    expect(res.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const raw = res.rawPayload.toString('latin1');
    expect(raw).toContain('a.txt');
    expect(raw).toContain('b.txt');
    expect(raw).toContain('a (2).txt');
    expect(raw).toContain('contents of b.txt');
  });

  it('404s for an unknown group', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/raastos/zz/groups/grp_none/zip',
    });
    expect(res.statusCode).toBe(404);
  });
});
