import { describe, expect, it } from 'vitest';
import { isCodeShaped } from '../src/lib/use-code-lang.js';

describe('isCodeShaped (structure decides, hljs only labels)', () => {
  it('accepts structural text', () => {
    expect(isCodeShaped('def f(a):\n    return a')).toBe(true);
    expect(isCodeShaped('const x = 1;\nfunction go() { return x; }')).toBe(true);
    expect(isCodeShaped('{"key": "value", "n": [1, 2, 3]}')).toBe(true);
  });

  it('rejects prose, notes, and markdown lists', () => {
    expect(isCodeShaped('Ship the landing tonight, then decide the theme tomorrow.')).toBe(false);
    expect(isCodeShaped('# Meeting notes\n\n- call the vendor\n- ship it')).toBe(false);
    expect(isCodeShaped('The quick brown fox jumps over the lazy dog. '.repeat(8))).toBe(false);
    expect(isCodeShaped('call vendor\npick up groceries\nmeeting moved to 4pm')).toBe(false);
  });
});
