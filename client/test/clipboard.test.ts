import { describe, expect, it } from 'vitest';
import { classifyPaste } from '../src/lib/clipboard.js';

function fakeDataTransfer({
  files = [],
  text = '',
}: {
  files?: Array<{ name: string }>;
  text?: string;
}): DataTransfer {
  return {
    files,
    getData: (type: string) => (type === 'text/plain' ? text : ''),
  } as unknown as DataTransfer;
}

describe('classifyPaste', () => {
  it('prefers pasted files (screenshots) over text', () => {
    const result = classifyPaste(
      fakeDataTransfer({ files: [{ name: 'image.png' }], text: 'ignored' }),
    );
    expect(result.kind).toBe('files');
  });

  it('classifies a lone URL as a link', () => {
    expect(classifyPaste(fakeDataTransfer({ text: 'https://github.com/a/b' }))).toEqual({
      kind: 'link',
      content: 'https://github.com/a/b',
    });
  });

  it('classifies everything else as text', () => {
    expect(classifyPaste(fakeDataTransfer({ text: 'SELECT * FROM users' }))).toEqual({
      kind: 'text',
      content: 'SELECT * FROM users',
    });
    expect(
      classifyPaste(fakeDataTransfer({ text: 'see https://a.com and https://b.com' })).kind,
    ).toBe('text');
  });

  it('returns empty for blank clipboards', () => {
    expect(classifyPaste(fakeDataTransfer({ text: '   ' }))).toEqual({ kind: 'empty' });
    expect(classifyPaste(null)).toEqual({ kind: 'empty' });
  });
});
