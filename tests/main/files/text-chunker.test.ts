// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { chunkTextForRag } from '@main/files/text-chunker';

describe('text chunker', () => {
  it('keeps short markdown as one chunk with offsets', () => {
    const chunks = chunkTextForRag('# Title\n\nShort body.', {
      targetChars: 1200,
      overlapChars: 180,
      minChunkChars: 120,
    });

    expect(chunks).toEqual([
      {
        chunkIndex: 0,
        content: '# Title\n\nShort body.',
        charStart: 0,
        charEnd: 20,
        tokenEstimate: 5,
      },
    ]);
  });

  it('splits long text and keeps overlap', () => {
    const paragraph = 'Локальный RAG должен работать спокойно и предсказуемо. ';
    const text = paragraph.repeat(80);
    const chunks = chunkTextForRag(text, {
      targetChars: 900,
      overlapChars: 120,
      minChunkChars: 120,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]?.chunkIndex).toBe(0);
    expect(chunks[1]?.charStart).toBeLessThan(chunks[0]?.charEnd ?? 0);
    expect(chunks.every((chunk) => chunk.content.length <= 1100)).toBe(true);
  });
});
