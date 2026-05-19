import { createHash } from 'node:crypto';

export type LocalEmbeddingResult = {
  readonly runtime: 'local-hash-v1';
  readonly version: 1;
  readonly dimension: 64;
  readonly vector: readonly number[];
};

export function createLocalEmbeddingRuntime() {
  const dimension = 64 as const;

  return {
    runtime: 'local-hash-v1' as const,
    version: 1 as const,
    dimension,
    isAvailable: () => true,
    async embedText(text: string): Promise<LocalEmbeddingResult> {
      const vector = new Array<number>(dimension).fill(0);
      const tokens = text.toLocaleLowerCase('ru-RU').match(/[\p{L}\p{N}_]+/gu) ?? [];

      for (const token of tokens) {
        const digest = createHash('sha256').update(token).digest();
        const index = (digest[0] ?? 0) % dimension;
        const sign = (digest[1] ?? 0) % 2 === 0 ? 1 : -1;
        vector[index] = (vector[index] ?? 0) + sign;
      }

      const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
      const normalizedVector =
        magnitude === 1 && vector.every((value) => value === 0)
          ? createFallbackVector(dimension)
          : vector;

      return {
        runtime: 'local-hash-v1',
        version: 1,
        dimension,
        vector: normalizedVector.map((value) => value / magnitude),
      };
    },
  };
}

function createFallbackVector(dimension: number): number[] {
  const vector = new Array<number>(dimension).fill(0);
  vector[0] = 1;
  return vector;
}
