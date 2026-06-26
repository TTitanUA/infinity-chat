import { reachVisibleTo, type StoryReach } from '@shared/story-knowledge-reach';

/**
 * Единое правило видимости факта (§1.3 редизайна модели знания,
 * `00plans/story-knowledge-model-redesign-plan.md`). Эпистемику резолвит КОД, а не модель — это тот
 * единственный шов, в который мигрируют ad-hoc файрволы (связи сейчас; атрибуты — с приходом
 * per-attribute reach в Ф5).
 *
 * Правило:
 * - `viewerEntityId == null` → всеведущий потребитель (нарратор/писатель/экстракт): видит всё;
 * - viewer — субъект факта → всегда видит своё (приватность не прячет факт от его носителя);
 * - иначе — по охвату `reach`.
 */
export function canViewerSeeFact(input: {
  readonly subjectEntityId: string;
  readonly reach: StoryReach;
  readonly viewerEntityId?: string | null;
}): boolean {
  if (input.viewerEntityId === undefined || input.viewerEntityId === null) {
    return true;
  }

  if (input.viewerEntityId === input.subjectEntityId) {
    return true;
  }

  return reachVisibleTo(input.reach, input.viewerEntityId);
}
