export type TextChunk = {
  readonly chunkIndex: number;
  readonly content: string;
  readonly tokenEstimate: number;
  readonly charStart: number;
  readonly charEnd: number;
};

export type TextChunkerOptions = {
  readonly targetChars?: number;
  readonly overlapChars?: number;
  readonly minChunkChars?: number;
};

const defaultOptions = {
  targetChars: 1200,
  overlapChars: 180,
  minChunkChars: 120,
} as const;

function estimateTokens(content: string): number {
  return Math.max(1, Math.ceil(content.length / 4));
}

function normalizeOptions(options: TextChunkerOptions) {
  const targetChars = options.targetChars ?? defaultOptions.targetChars;
  const overlapChars = options.overlapChars ?? defaultOptions.overlapChars;
  const minChunkChars = options.minChunkChars ?? defaultOptions.minChunkChars;

  if (targetChars < 1) {
    throw new RangeError('targetChars must be positive.');
  }

  if (overlapChars < 0 || overlapChars >= targetChars) {
    throw new RangeError('overlapChars must be non-negative and smaller than targetChars.');
  }

  if (minChunkChars < 1 || minChunkChars > targetChars) {
    throw new RangeError('minChunkChars must be positive and no larger than targetChars.');
  }

  return { targetChars, overlapChars, minChunkChars };
}

export function chunkText(text: string, options: TextChunkerOptions = {}): TextChunk[] {
  const { targetChars, overlapChars, minChunkChars } = normalizeOptions(options);

  if (text.length === 0) {
    return [];
  }

  const chunks: TextChunk[] = [];
  let charStart = 0;

  while (charStart < text.length) {
    let charEnd = Math.min(charStart + targetChars, text.length);

    if (charEnd < text.length && text.length - charEnd < minChunkChars && chunks.length > 0) {
      charEnd = text.length;
    }

    const content = text.slice(charStart, charEnd);

    chunks.push({
      chunkIndex: chunks.length,
      content,
      charStart,
      charEnd,
      tokenEstimate: estimateTokens(content),
    });

    if (charEnd >= text.length) {
      break;
    }

    charStart = Math.max(charEnd - overlapChars, charStart + 1);
  }

  return chunks;
}
