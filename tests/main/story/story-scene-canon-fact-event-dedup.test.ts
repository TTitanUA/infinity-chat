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
 * `areStoryTextsNearDuplicate` (рус-стемминг), как и живая память.
 *
 * Ф4 (00plans/story-stress-gripes-plan.md, G-B): «дедуп-капкан» — раньше факт-vs-СОБЫТИЕ сравнивался
 * на том же 0.86-пороге, что и факт-vs-ФАКТ. Деривационная инструкция специально просит НЕ
 * пересказывать событие дословно (снять обёртку говорения «X раскрыл, что…»), но слабая локалка
 * перефразирует слабо → Jaccard честной деривации легко оказывается ≥0.86 → факт съедался. Порог
 * факт-vs-событие поднят до 0.95: копипаста ловится, честная деривация с заметным перефразом (обёртка
 * снята + смысл переформулирован) выживает. Факт-vs-ФАКТ остаётся на 0.86.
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

  // Ф4 (G-B): «дедуп-капкан» — честная деривация со снятой обёрткой говорения («Юна раскрыла, что…»)
  // раньше давала root-Jaccard ~0.87 с событием (в диапазоне 0.86 ≤ J < 0.95) и съедалась на прежнем
  // едином 0.86-пороге. Факт-vs-событие теперь ловит только J≥0.95 — этот факт выживает.
  it('Ф4 (G-B): факт-парафраз события (обёртка говорения снята) выживает при 0.86 ≤ J < 0.95', () => {
    const events = [
      event(
        'Юна раскрыла, что за скупкой старых домов возле маяка на северной окраине Серого мыса ' +
          'стоит крупная инвестиционная компания Мыс-Инвест.',
      ),
    ];
    const facts = [
      fact({
        fact:
          'За скупкой старых домов возле маяка на северной окраине Серого мыса стоит крупная ' +
          'инвестиционная компания Мыс-Инвест.',
      }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
  });

  // Ф4 (G-B): дословная копипаста ловится даже когда порядок слов переставлен (обходит быстрый
  // exact-normalize путь, но всё равно попадает под Jaccard ≥0.95 — те же корни слов, просто в другом
  // порядке, а не честная деривация с переформулировкой).
  it('Ф4 (G-B): дословная копипаста события дропается, даже с переставленным порядком слов', () => {
    const events = [
      event('Юна раскрыла, что за скупкой домов на мысу стоит компания Мыс-Инвест.'),
    ];
    const facts = [
      fact({
        fact: 'За скупкой домов на мысу стоит компания Мыс-Инвест, как раскрыла Юна.',
      }),
    ];

    expect(dedupeCanonFactsAgainstEvents(facts, events)).toHaveLength(0);
  });

  // Ф4 (G-B): факт-vs-ФАКТ остаётся на исходном 0.86 — перефраз ДВУХ фактов друг о друге внутри
  // одного прохода почти всегда дубль, порог здесь НЕ ужесточаем (иначе снова Fix 9 «один смысл в
  // двух записях канона», только теперь среди самих фактов).
  it('Ф4 (G-B): факт-vs-факт дубль на пороге 0.86 дропается как раньше', () => {
    const events: StoryCompletionCanonEvent[] = [];
    const facts = [
      fact({ fact: 'Маяк на Сером мысу меняет ритм света в сильный шторм каждую зиму.' }),
      fact({ fact: 'Маяк на Сером мысу меняет ритм света в сильный шторм зимой.' }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]?.result.fact).toBe(
      'Маяк на Сером мысу меняет ритм света в сильный шторм каждую зиму.',
    );
  });
});
