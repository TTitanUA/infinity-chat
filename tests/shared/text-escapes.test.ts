import { describe, expect, it } from 'vitest';
import { decodeLiteralTextEscapes } from '@shared/lib/text-escapes';

describe('decodeLiteralTextEscapes', () => {
  it('decodes literal \\n / \\r / \\r\\n into a real newline', () => {
    expect(decodeLiteralTextEscapes('a\\nb')).toBe('a\nb');
    expect(decodeLiteralTextEscapes('a\\rb')).toBe('a\nb');
    expect(decodeLiteralTextEscapes('a\\r\\nb')).toBe('a\nb');
  });

  it('decodes literal \\t into a tab', () => {
    expect(decodeLiteralTextEscapes('a\\tb')).toBe('a\tb');
  });

  it('leaves real newlines and ordinary text untouched', () => {
    expect(decodeLiteralTextEscapes('a\nb')).toBe('a\nb');
    expect(decodeLiteralTextEscapes('школа) Попробовать')).toBe('школа) Попробовать');
    expect(decodeLiteralTextEscapes('')).toBe('');
  });
});
