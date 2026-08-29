import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp, createDeps, type AppDeps } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';

export interface TestCtx {
  app: FastifyInstance;
  deps: AppDeps;
  dir: string;
}

export async function makeTestApp(overrides: Partial<Config> = {}): Promise<TestCtx> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raasto-test-'));
  const config: Config = {
    ...loadConfig({}),
    dataDir: dir,
    clientDistDir: null,
    rateLimitMax: 100_000,
    uploadRateLimitMax: 100_000,
    ...overrides,
  };
  const deps = createDeps(config);
  const app = await buildApp(deps, { logger: false });
  return { app, deps, dir };
}

export async function destroyTestApp(ctx: TestCtx): Promise<void> {
  await ctx.app.close();
  ctx.deps.db.close();
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

export function multipartPayload(
  files: Array<{ field?: string; filename: string; contentType: string; data: Buffer | string }>,
  fields: Record<string, string> = {},
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = '----raastotestboundary';
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\ncontent-disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\ncontent-disposition: form-data; name="${file.field ?? 'file'}"; filename="${file.filename}"\r\ncontent-type: ${file.contentType}\r\n\r\n`,
      ),
    );
    chunks.push(Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

export const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  // minimal IHDR chunk: 3x2 pixels, 8-bit RGB
  Buffer.from([0x00, 0x00, 0x00, 0x0d]),
  Buffer.from('IHDR'),
  Buffer.from([0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x02, 0x08, 0x02, 0x00, 0x00, 0x00]),
  Buffer.from([0x12, 0x34, 0x56, 0x78]),
]);
