import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { classify, detectMime, isTextMime } from '../src/lib/detect-type.js';
import { parseRange } from '../src/lib/http-util.js';
import { PNG_BYTES } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raasto-detect-'));

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(name: string, data: Buffer | string): string {
  const p = path.join(dir, name);
  fs.writeFileSync(p, data);
  return p;
}

describe('detectMime', () => {
  it('sniffs magic bytes and marks them trusted', async () => {
    const png = write('x', PNG_BYTES);
    expect(await detectMime(png, null, null)).toEqual({ mime: 'image/png', trusted: true });

    const pdf = write('y', Buffer.from('%PDF-1.4 fake pdf content here'));
    expect(await detectMime(pdf, null, null)).toEqual({ mime: 'application/pdf', trusted: true });
  });

  it('falls back to the file extension, still trusted', async () => {
    const txt = write('z', 'just some words');
    expect(await detectMime(txt, 'notes.txt', null)).toEqual({ mime: 'text/plain', trusted: true });
    expect(await detectMime(txt, 'data.json', null)).toEqual({
      mime: 'application/json',
      trusted: true,
    });
  });

  it('uses the client hint last, untrusted', async () => {
    const blob = write('w', 'no signature, no extension');
    expect(await detectMime(blob, 'noext', 'application/x-custom')).toEqual({
      mime: 'application/x-custom',
      trusted: false,
    });
    expect(await detectMime(blob, null, 'invalid mime!!')).toEqual({
      mime: 'application/octet-stream',
      trusted: false,
    });
  });
});

describe('classify', () => {
  it('maps image/* to image, everything else to file', () => {
    expect(classify('image/png')).toBe('image');
    expect(classify('video/mp4')).toBe('file');
    expect(classify('application/pdf')).toBe('file');
  });
});

describe('isTextMime', () => {
  it('recognizes text-ish mimes', () => {
    expect(isTextMime('text/html')).toBe(true);
    expect(isTextMime('application/json')).toBe(true);
    expect(isTextMime('image/png')).toBe(false);
  });
});

describe('parseRange', () => {
  it('parses normal, open-ended, and suffix ranges', () => {
    expect(parseRange('bytes=0-4', 10)).toEqual({ start: 0, end: 4 });
    expect(parseRange('bytes=5-', 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange('bytes=0-999', 10)).toEqual({ start: 0, end: 9 });
  });

  it('flags invalid ranges and ignores unsupported ones', () => {
    expect(parseRange('bytes=10-', 10)).toBe('invalid');
    expect(parseRange('bytes=-', 10)).toBe('invalid');
    expect(parseRange('bytes=0-1,4-5', 10)).toBeNull();
    expect(parseRange(undefined, 10)).toBeNull();
  });
});
