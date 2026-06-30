import type { StoryCandidate } from '@shared/story-scene-memory';
import { areStoryTextsNearDuplicate } from './story-scene-memory-reflection';

/**
 * № 9 п.3: семантический дедуп Top-K кандидатов ПЕРЕД сборкой промпта НПС.
 *
 * В живом ходе пул дедупит только по точному `kind:id` (`story-candidate-pool.ts`), а реальный
 * корневой дедуп 0.86 работал лишь на завершении сцены — поэтому противоречивые перефразы одного
 * факта («Анна устала» / «Анна вымотана») доживали до Top-K и сбивали слабую локалку. Здесь идём по
 * уже отранжированному реранком списку и выбрасываем near-дубликаты уже принятых: выживает
 * выше-ранговый (релевантнее). Тот же порог/стемминг, что и при свёртке памяти.
 */
export function dedupeStoryTopKCandidates(
  candidates: readonly StoryCandidate[],
): StoryCandidate[] {
  const kept: StoryCandidate[] = [];

  for (const candidate of candidates) {
    const isDuplicate = kept.some((existing) =>
      areStoryTextsNearDuplicate(existing.text, candidate.text),
    );

    if (!isDuplicate) {
      kept.push(candidate);
    }
  }

  return kept;
}
