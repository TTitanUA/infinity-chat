import type { CreateMemoryCandidateInput } from '@main/db/repositories';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import type { MemoryExtractionKnownItem } from './memory-candidate-extractor';

/**
 * Семантический дедуп кандидатов памяти (поверх токенного near-duplicate из воркера).
 *
 * Токенный дедуп ловит перефразировки только при высоком пересечении слов, поэтому story-режим
 * накапливал повторы одного факта разными словами («Димка замер от страха» / «Димка цепенеет в
 * ужасе»). Здесь сравниваем эмбеддинги: кандидат отбрасывается, если он слишком близок (косинус ≥
 * порога) к уже известной памяти ИЛИ к уже принятому в этом батче кандидату.
 *
 * Порог консервативный (по умолчанию ~0.84 под MiniLM-класс) и переопределяется
 * `INFINITY_MEMORY_DEDUP_COSINE`. Любой сбой эмбеддингов → возвращаем вход как есть (token-дедуп
 * уже отработал), чтобы фоновый экстракт оставался best-effort.
 */

export const DEFAULT_MEMORY_DEDUP_COSINE = 0.84;

export function resolveMemoryDedupCosineThreshold(raw: string | undefined): number {
  if (raw === undefined) {
    return DEFAULT_MEMORY_DEDUP_COSINE;
  }

  const parsed = Number.parseFloat(raw);

  return Number.isFinite(parsed) && parsed > 0 && parsed <= 1 ? parsed : DEFAULT_MEMORY_DEDUP_COSINE;
}

export async function dedupeMemoryCandidatesBySimilarity(input: {
  readonly candidates: readonly CreateMemoryCandidateInput[];
  readonly knownMemory: readonly MemoryExtractionKnownItem[];
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly threshold: number;
}): Promise<CreateMemoryCandidateInput[]> {
  const { candidates, knownMemory, embeddingRuntime, threshold } = input;

  if (candidates.length === 0) {
    return [...candidates];
  }

  try {
    const knownTexts = knownMemory
      .map((item) => item.content.trim())
      .filter((text) => text.length > 0);
    const candidateTexts = candidates.map((candidate) => candidate.content);
    const vectors = await embeddingRuntime.embed([...knownTexts, ...candidateTexts]);
    const knownVectors = vectors.slice(0, knownTexts.length);
    const candidateVectors = vectors.slice(knownTexts.length);
    const acceptedVectors: (readonly number[])[] = [...knownVectors];
    const accepted: CreateMemoryCandidateInput[] = [];

    candidates.forEach((candidate, index) => {
      const vector = candidateVectors[index];

      if (
        vector !== undefined &&
        acceptedVectors.some((other) => cosineSimilarity(other, vector) >= threshold)
      ) {
        return;
      }

      accepted.push(candidate);

      if (vector !== undefined) {
        acceptedVectors.push(vector);
      }
    });

    return accepted;
  } catch {
    return [...candidates];
  }
}

function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  const length = Math.min(left.length, right.length);
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;

    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }

  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }

  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}
