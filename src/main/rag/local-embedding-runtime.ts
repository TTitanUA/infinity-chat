import { createHash } from 'node:crypto';
import type { EmbeddingRuntime } from '@main/files/file-ingestion-pipeline';

const dimensions = 64;

function embedOne(text: string): number[] {
  const vector = Array.from({ length: dimensions }, () => 0);
  const normalized = text.normalize('NFKC').toLowerCase();
  const tokens = normalized.match(/[\p{L}\p{N}_]+/gu) ?? [normalized];

  for (const token of tokens) {
    const digest = createHash('sha256').update(token).digest();

    for (let index = 0; index < digest.length; index += 2) {
      const bucket = (digest[index] ?? 0) % dimensions;
      const sign = (digest[index + 1] ?? 0) % 2 === 0 ? 1 : -1;
      vector[bucket] = (vector[bucket] ?? 0) + sign;
    }
  }

  const magnitude = Math.hypot(...vector);

  if (magnitude === 0) {
    return vector;
  }

  return vector.map((value) => value / magnitude);
}

export function createLocalHashEmbeddingRuntime(): EmbeddingRuntime {
  return {
    name: 'local-hash-v1',
    version: '1',
    dimensions,
    embed: async (texts) => texts.map(embedOne),
  };
}
