// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { CreateMemoryCandidateInput } from '@main/db/repositories';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import type { MemoryExtractionKnownItem } from '@main/memory/memory-candidate-extractor';
import {
  DEFAULT_MEMORY_DEDUP_COSINE,
  dedupeMemoryCandidatesBySimilarity,
  resolveMemoryDedupCosineThreshold,
} from '@main/memory/memory-semantic-dedupe';

function candidate(content: string): CreateMemoryCandidateInput {
  return {
    scopeType: 'session',
    projectId: 'project-1',
    sessionId: 'session-1',
    type: 'fact',
    content,
    confidence: 0.8,
    sourceType: 'message',
    sourceMessageId: 'message-1',
    metadata: { extractor: 'test' },
  };
}

function known(content: string): MemoryExtractionKnownItem {
  return { source: 'pending-candidate', type: 'fact', content };
}

// Стаб-рантайм: отдаёт заранее заданный вектор по тексту (нормализованные эмбеддинги имитируем
// вручную, чтобы косинус был предсказуем).
function stubEmbeddingRuntime(byText: Record<string, readonly number[]>): EmbeddingRuntime {
  return {
    name: 'stub',
    version: '1',
    dimensions: 3,
    metadata: { kind: 'transformers-local', model: 'stub', name: 'stub', version: '1', dimensions: 3 },
    isFallback: false,
    embed: vi.fn(async (texts: readonly string[]) =>
      texts.map((text) => byText[text.trim()] ?? [0, 0, 0]),
    ),
  } as unknown as EmbeddingRuntime;
}

describe('resolveMemoryDedupCosineThreshold', () => {
  it('uses the default when unset or invalid, and a valid override otherwise', () => {
    expect(resolveMemoryDedupCosineThreshold(undefined)).toBe(DEFAULT_MEMORY_DEDUP_COSINE);
    expect(resolveMemoryDedupCosineThreshold('nonsense')).toBe(DEFAULT_MEMORY_DEDUP_COSINE);
    expect(resolveMemoryDedupCosineThreshold('1.5')).toBe(DEFAULT_MEMORY_DEDUP_COSINE);
    expect(resolveMemoryDedupCosineThreshold('0.9')).toBe(0.9);
  });
});

describe('dedupeMemoryCandidatesBySimilarity', () => {
  it('drops a candidate that paraphrases an already-accepted one but keeps distinct facts', async () => {
    const runtime = stubEmbeddingRuntime({
      'Димка замер от страха': [1, 0, 0],
      'Совсем другой факт про Макса': [0, 1, 0],
      'Димка цепенеет в ужасе': [0.99, 0.1, 0], // близко к первому
    });

    const result = await dedupeMemoryCandidatesBySimilarity({
      candidates: [
        candidate('Димка замер от страха'),
        candidate('Совсем другой факт про Макса'),
        candidate('Димка цепенеет в ужасе'),
      ],
      knownMemory: [],
      embeddingRuntime: runtime,
      threshold: 0.84,
    });

    expect(result.map((entry) => entry.content)).toEqual([
      'Димка замер от страха',
      'Совсем другой факт про Макса',
    ]);
  });

  it('drops a candidate too similar to existing known memory', async () => {
    const runtime = stubEmbeddingRuntime({
      'Артем — КМС по кикбоксингу': [0, 0, 1],
      'Артем — кандидат в мастера спорта по кикбоксингу': [0.02, 0, 0.99],
      'Новый независимый факт': [0, 1, 0],
    });

    const result = await dedupeMemoryCandidatesBySimilarity({
      candidates: [
        candidate('Артем — кандидат в мастера спорта по кикбоксингу'),
        candidate('Новый независимый факт'),
      ],
      knownMemory: [known('Артем — КМС по кикбоксингу')],
      embeddingRuntime: runtime,
      threshold: 0.84,
    });

    expect(result.map((entry) => entry.content)).toEqual(['Новый независимый факт']);
  });

  it('returns candidates unchanged when embedding fails (best-effort)', async () => {
    const runtime = {
      name: 'stub',
      version: '1',
      dimensions: 3,
      metadata: { kind: 'transformers-local', model: 'stub', name: 'stub', version: '1', dimensions: 3 },
      isFallback: false,
      embed: vi.fn(async () => {
        throw new Error('embedding service down');
      }),
    } as unknown as EmbeddingRuntime;

    const candidates = [candidate('A'), candidate('B')];
    const result = await dedupeMemoryCandidatesBySimilarity({
      candidates,
      knownMemory: [],
      embeddingRuntime: runtime,
      threshold: 0.84,
    });

    expect(result.map((entry) => entry.content)).toEqual(['A', 'B']);
  });
});
