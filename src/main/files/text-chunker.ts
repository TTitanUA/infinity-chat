export type TextChunkerOptions = {
  readonly targetChars: number;
  readonly overlapChars: number;
  readonly minChunkChars: number;
};

export type RagTextChunk = {
  readonly chunkIndex: number;
  readonly content: string;
  readonly charStart: number;
  readonly charEnd: number;
  readonly tokenEstimate: number;
};

export function chunkTextForRag(text: string, options: TextChunkerOptions): RagTextChunk[] {
  if (text.length === 0) {
    return [];
  }

  if (text.length <= options.targetChars) {
    return [createChunk(0, text, 0, text.length)];
  }

  const chunks: RagTextChunk[] = [];
  let charStart = 0;

  while (charStart < text.length) {
    const targetEnd = Math.min(charStart + options.targetChars, text.length);
    const charEnd =
      targetEnd === text.length
        ? targetEnd
        : findChunkEnd(text, charStart, targetEnd, options.minChunkChars);
    const content = text.slice(charStart, charEnd);
    chunks.push(createChunk(chunks.length, content, charStart, charEnd));

    if (charEnd === text.length) {
      break;
    }

    const nextStart = Math.max(0, charEnd - options.overlapChars);
    charStart = nextStart > charStart ? nextStart : charEnd;
  }

  return chunks;
}

function findChunkEnd(
  text: string,
  charStart: number,
  targetEnd: number,
  minChunkChars: number,
): number {
  const minimumEnd = Math.min(charStart + minChunkChars, targetEnd);

  for (let index = targetEnd; index > minimumEnd; index -= 1) {
    if (/\s/u.test(text[index - 1] ?? '')) {
      return index;
    }
  }

  return targetEnd;
}

function createChunk(
  chunkIndex: number,
  content: string,
  charStart: number,
  charEnd: number,
): RagTextChunk {
  return {
    chunkIndex,
    content,
    charStart,
    charEnd,
    tokenEstimate: estimateTokens(content),
  };
}

function estimateTokens(content: string): number {
  const normalized = content.trim().replace(/^#+\s+/u, '');

  if (normalized.length === 0) {
    return 0;
  }

  return Math.ceil(normalized.split(/\s+/u).length * 1.35);
}
