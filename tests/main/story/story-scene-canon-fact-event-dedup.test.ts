// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { dedupeCanonFactsAgainstEvents } from '@main/story/story-scene-completion';
import {
  storyCompletionCanonEventSchema,
  storyCompletionCanonFactSchema,
  type StoryCompletionCanonEvent,
  type StoryCompletionCanonFact,
} from '@shared/story-completion';

/**
 * Fix 9 качество (00plans/story-canon-refinement-plan.md): пост-дедуп по смыслу — дериват фактов не
 * должен ДУБЛИРОВАТЬ формулировку события (один смысл в двух канон-слоях). Переиспользует
 * `areStoryTextsNearDuplicate` (0.86-порог + рус-стемминг), как и живая память.
 */

function fact(overrides: Partial<StoryCompletionCanonFact['result']> = {}): StoryCompletionCanonFact {
  return storyCompletionCanonFactSchema.parse({
    id: `fact-${Math.random()}`,
    relation: 'new',
    action: 'create',
    existingEntity: null,
    result: {
      name: overrides.fact ?? overrides.summary ?? 'Факт',
      label: overrides.fact ?? overrides.summary ?? 'Факт',
      summary: overrides.summary ?? '',
      fact: overrides.fact ?? '',
      status: 'принято',
    },
    decision: 'approved',
  });
}

function event(summary: string): StoryCompletionCanonEvent {
  return storyCompletionCanonEventSchema.parse({
    id: `event-${Math.random()}`,
    summary,
    entityLinks: [],
    decision: 'approved',
  });
}

describe('dedupeCanonFactsAgainstEvents', () => {
  it('дропает факт, near-duplicate формулировке события', () => {
    const events = [event('Лика решила плыть к островам одна.')];
    const facts = [fact({ fact: 'Лика решила плыть к островам одна.' })];

    expect(dedupeCanonFactsAgainstEvents(facts, events)).toHaveLength(0);
  });

  it('оставляет факт, не дублирующий ни одно событие', () => {
    const events = [event('Гордей рассказал, что Осип сам погасил свет.')];
    const facts = [
      fact({ fact: 'Осип Верес намеренно погасил свет маяка в ночь исчезновения.' }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]?.result.fact).toBe(
      'Осип Верес намеренно погасил свет маяка в ночь исчезновения.',
    );
  });

  it('схлопывает дубли внутри самих фактов, сохраняя порядок первого вхождения', () => {
    const events: StoryCompletionCanonEvent[] = [];
    const facts = [
      fact({ fact: 'Маяк меняет ритм света в шторм.' }),
      fact({ fact: 'Маяк меняет ритм света в шторм.' }),
      fact({ fact: 'Гостиница «Прибой» закрывается на зиму.' }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(2);
    expect(result[0]?.result.fact).toBe('Маяк меняет ритм света в шторм.');
    expect(result[1]?.result.fact).toBe('Гостиница «Прибой» закрывается на зиму.');
  });

  it('падает обратно на summary, если fact пуст', () => {
    const events = [event('Осип признался, что сам погасил маяк.')];
    const facts = [fact({ summary: 'Осип признался, что сам погасил маяк.' })];

    expect(dedupeCanonFactsAgainstEvents(facts, events)).toHaveLength(0);
  });
});
