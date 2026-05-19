// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { chunkText } from '@main/files/text-chunker';

describe('text chunker', () => {
  it('returns one positioned chunk for short text', () => {
    const text = 'Short note for indexing.';

    expect(chunkText(text)).toEqual([
      {
        chunkIndex: 0,
        content: text,
        charStart: 0,
        charEnd: text.length,
        tokenEstimate: Math.ceil(text.length / 4),
      },
    ]);
  });

  it('splits long text with deterministic overlap and offsets', () => {
    const text = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const chunks = chunkText(text, {
      targetChars: 12,
      overlapChars: 4,
      minChunkChars: 6,
    });

    expect(chunks).toEqual([
      {
        chunkIndex: 0,
        content: 'abcdefghijkl',
        charStart: 0,
        charEnd: 12,
        tokenEstimate: 3,
      },
      {
        chunkIndex: 1,
        content: 'ijklmnopqrst',
        charStart: 8,
        charEnd: 20,
        tokenEstimate: 3,
      },
      {
        chunkIndex: 2,
        content: 'qrstuvwxyz01',
        charStart: 16,
        charEnd: 28,
        tokenEstimate: 3,
      },
      {
        chunkIndex: 3,
        content: 'yz0123456789',
        charStart: 24,
        charEnd: 36,
        tokenEstimate: 3,
      },
    ]);
  });

  it('merges a tiny tail into the previous chunk', () => {
    const text = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const chunks = chunkText(text, {
      targetChars: 15,
      overlapChars: 3,
      minChunkChars: 10,
    });

    expect(chunks.at(-1)).toEqual(
      expect.objectContaining({
        content: 'mnopqrstuvwxyz0123456789',
        charStart: 12,
        charEnd: text.length,
      }),
    );
    expect(chunks).toHaveLength(2);
  });
});
