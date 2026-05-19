// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { parseTextContent, parseTextFile } from '@main/files/file-parser';

describe('file parser', () => {
  it('strips UTF-8 BOM from text content', () => {
    expect(parseTextFile(Buffer.from('\uFEFFHello text', 'utf8'))).toBe('Hello text');
  });

  it('rejects invalid UTF-8', () => {
    expect(() => parseTextFile(Uint8Array.from([0xff, 0xfe, 0xfd]))).toThrow(
      'Text file must be valid UTF-8.',
    );
  });

  it('rejects NUL and binary-looking content', () => {
    expect(() => parseTextContent('hello\u0000world')).toThrow(
      'Text file appears to be binary.',
    );
    expect(() => parseTextContent('abc\u0001\u0002def')).toThrow(
      'Text file appears to be binary.',
    );
  });

  it('rejects empty text', () => {
    expect(() => parseTextContent(' \n\t ')).toThrow('Text file is empty.');
  });
});
