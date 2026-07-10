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
 *
 * Ф4 (00plans/story-h-gripes-plan.md, H-D): 0.95 ловит только почти-дословную копипасту. Живые H-D-пары
 * лежат на root-Jaccard 0.37–0.53 (факт добавляет придаточные — union раздувается, Jaccard-порог их не
 * ловит вообще) — нужен CONTAINMENT (shared/min) + совпадение головного глагола факта и события.
 * Поведение дедупа ТАКЖЕ поменялось: дубль-vs-СОБЫТИЕ больше не молчаливо дропается, а помечается
 * `relation:'duplicate', action:'skip'` и остаётся в review-пакете видимым (ревьюер решает сам).
 * Дубль-vs-ФАКТ (внутри батча, ниже) — не в скоупе H-D, остаётся тихим дропом как раньше.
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
  it('помечает факт duplicate/skip (видимо, не молча), если он near-duplicate формулировке события', () => {
    const events = [event('Лика решила плыть к островам одна.')];
    const facts = [fact({ fact: 'Лика решила плыть к островам одна.' })];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
  });

  it('оставляет факт новым (relation new), если он не дублирует ни одно событие', () => {
    const events = [event('Гордей рассказал, что Осип сам погасил свет.')];
    const facts = [
      fact({ fact: 'Осип Верес намеренно погасил свет маяка в ночь исчезновения.' }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'new', action: 'create' });
    expect(result[0]?.result.fact).toBe(
      'Осип Верес намеренно погасил свет маяка в ночь исчезновения.',
    );
  });

  it('схлопывает дубли внутри самих фактов (тихо, не в скоупе H-D), сохраняя порядок первого вхождения', () => {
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

  it('падает обратно на summary, если fact пуст, и помечает duplicate/skip видимо', () => {
    const events = [event('Осип признался, что сам погасил маяк.')];
    const facts = [fact({ summary: 'Осип признался, что сам погасил маяк.' })];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
  });

  // Ф4 (G-B): «дедуп-капкан» — честная деривация со снятой обёрткой говорения («Юна раскрыла, что…»)
  // раньше давала root-Jaccard ~0.87 с событием (в диапазоне 0.86 ≤ J < 0.95) и съедалась на прежнем
  // едином 0.86-пороге. Факт-vs-событие теперь ловит только J≥0.95 — этот факт выживает.
  // Ф4 (H-D): это ОДНОВРЕМЕННО «факт-раскрытие, вложенное в длинное событие» — containment у него
  // высокий (почти вся лексика факта содержится в событии), но защищает головной глагол: событие
  // начинается с «раскрыла» (раскрытие), факт — с «стоит»/не содержит глагольной формы вовсе.
  // Фиксируем поведение: факт выживает НЕ из-за низкого containment, а из-за несовпадения глагола.
  it('Ф4 (G-B/H-D): факт-раскрытие, вложенное в длинное событие (обёртка говорения снята), выживает', () => {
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
    expect(result[0]).toMatchObject({ relation: 'new', action: 'create' });
  });

  // Ф4 (G-B/H-D): дословная копипаста ловится даже когда порядок слов переставлен (обходит быстрый
  // exact-normalize путь, но всё равно попадает и под старый Jaccard≥0.95, и под новый containment+
  // головной глагол — те же корни слов и тот же глагол «раскрыла», просто в другом порядке).
  it('Ф4 (G-B/H-D): дословная копипаста события (переставленный порядок слов) помечается duplicate/skip', () => {
    const events = [
      event('Юна раскрыла, что за скупкой домов на мысу стоит компания Мыс-Инвест.'),
    ];
    const facts = [
      fact({
        fact: 'За скупкой домов на мысу стоит компания Мыс-Инвест, как раскрыла Юна.',
      }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
  });

  // Ф4 (G-B): факт-vs-ФАКТ остаётся на исходном 0.86 и тихом дропе — перефраз ДВУХ фактов друг о
  // друге внутри одного прохода почти всегда дубль, это не грип H-D (тот про факт-vs-СОБЫТИЕ), порог
  // и поведение здесь Ф4/H-D сознательно не трогает.
  it('Ф4 (G-B): факт-vs-факт дубль на пороге 0.86 тихо дропается как раньше', () => {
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

  // Ф4 (00plans/story-h-gripes-plan.md, H-D): живая пара из аудита стресс-прогона 2 — root-Jaccard
  // этой пары лежит в эмпирическом диапазоне 0.37–0.53 (факт добавляет придаточное «чтобы вместе»,
  // union раздувается), 0.95-порог её никогда не ловил. containment (shared/min) — высокий, потому что
  // факт СОХРАНЯЕТ практически всю лексику события и лишь перефразирует связку; головной глагол
  // «заключили» у факта и события совпадает — вместе это пересказ, а не новая durable-истина.
  it('Ф4 (H-D): containment ловит живую пару «заключили союз» (Jaccard-порог её не поймал бы)', () => {
    const events = [
      event('Лика, Марта и Гордей заключили союз для защиты маяка от Мыс-Инвест.'),
    ];
    const facts = [
      fact({
        fact: 'Лика, Марта и Гордей заключили союз, чтобы вместе защищать маяк от планов Мыс-Инвест.',
      }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
  });

  // Ф4 (H-D): вторая живая пара из аудита — «Тимофей стал информатором Лики» почти дословно
  // повторяется фактом с тем же головным глаголом «стал».
  it('Ф4 (H-D): containment ловит живую пару «стал информатором»', () => {
    const events = [event('Тимофей стал информатором Лики.')];
    const facts = [fact({ fact: 'Тимофей стал тайным информатором Лики.' })];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
  });

  // Ф4 (H-D): анти-капкан — честная деривация со СНЯТОЙ событийной обёрткой действия («заключили» →
  // «Существует союз») должна выживать: containment у неё тоже может быть высоким (общие
  // существительные-имена), но головной глагол факта («существует») не совпадает с глаголом события
  // («заключили») — гейт это ловит. Ровно anti-пример из промпта buildCanonFactDerivationIntroLines.
  it('Ф4 (H-D): честная деривация со снятой событийной обёрткой («Существует союз…») выживает', () => {
    const events = [
      event('Лика, Марта и Гордей заключили союз для защиты маяка от Мыс-Инвест.'),
    ];
    const facts = [
      fact({ fact: 'Существует союз Лики, Марты и Гордея с целью защиты маяка.' }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'new', action: 'create' });
  });

  // Ф4 (H-D): дедуп ОБЯЗАН сравнивать поле `fact` (не `summary`). Если summary факта почти повторяет
  // событие, а fact — самостоятельная непересказывающая формулировка, дубль ловить нельзя (summary —
  // вспомогательное поле для карточки, оно не участвует в сравнении, когда fact заполнен).
  it('Ф4 (H-D): дедуп сравнивает поле fact, а не summary', () => {
    const events = [event('Тимофей стал информатором Лики.')];
    const facts = [
      fact({
        fact: 'Тимофей делится с Ликой наблюдениями о планах компании «Мыс-Инвест».',
        summary: 'Тимофей стал информатором Лики.',
      }),
    ];

    const result = dedupeCanonFactsAgainstEvents(facts, events);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ relation: 'new', action: 'create' });
  });
});
