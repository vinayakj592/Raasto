import { describe, expect, it } from 'vitest';
import { detectLink, linkHost, normalizeRaastoName, validateRaastoName } from '../src/validation.js';

describe('normalizeRaastoName', () => {
  it('trims and lowercases', () => {
    expect(normalizeRaastoName('  Vinayak ')).toBe('vinayak');
    expect(normalizeRaastoName('PROJECT-X')).toBe('project-x');
  });
});

describe('validateRaastoName', () => {
  const valid = ['vinayak', 'project-x', 'ab', 'a1', '42', 'temp-2024', 'x'.repeat(64)];
  const invalid = [
    '',
    'a',
    '-abc',
    'abc-',
    'a_b',
    'a b',
    'a.b',
    'a/b',
    'ABC!',
    'x'.repeat(65),
    'héllo',
    '..',
    'favicon.ico',
  ];
  const reserved = ['api', 'API', ' Assets ', 'static', 'health', 'robots', 'new'];

  it.each(valid)('accepts %s', (name) => {
    expect(validateRaastoName(name)).toEqual({ ok: true, name: name.toLowerCase() });
  });

  it.each(invalid)('rejects %s', (name) => {
    expect(validateRaastoName(name).ok).toBe(false);
  });

  it.each(reserved)('rejects reserved name %s', (name) => {
    expect(validateRaastoName(name).ok).toBe(false);
  });

  it('normalizes before validating', () => {
    expect(validateRaastoName('  ViNaYaK  ')).toEqual({ ok: true, name: 'vinayak' });
  });
});

describe('detectLink', () => {
  it('detects plain http(s) URLs', () => {
    expect(detectLink('https://github.com/foo/bar')).toBe('https://github.com/foo/bar');
    expect(detectLink('  http://example.com  ')).toBe('http://example.com');
  });

  it('rejects non-URLs and multi-line text', () => {
    expect(detectLink('hello world')).toBeNull();
    expect(detectLink('https://a.com and more')).toBeNull();
    expect(detectLink('line1\nhttps://a.com')).toBeNull();
    expect(detectLink('SELECT * FROM users')).toBeNull();
    expect(detectLink('')).toBeNull();
  });

  it('rejects non-http schemes and dotless hosts', () => {
    expect(detectLink('javascript:alert(1)')).toBeNull();
    expect(detectLink('file:///etc/passwd')).toBeNull();
    expect(detectLink('ftp://example.com')).toBeNull();
    expect(detectLink('http://localhost')).toBeNull();
  });
});

describe('linkHost', () => {
  it('extracts host', () => {
    expect(linkHost('https://github.com/foo')).toBe('github.com');
    expect(linkHost('not a url')).toBeNull();
  });
});
