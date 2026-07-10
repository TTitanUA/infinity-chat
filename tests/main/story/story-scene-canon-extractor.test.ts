// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneCanonExtractionPrompt,
  buildStorySceneCanonRegeneratePrompt,
  parseStorySceneCanonExtraction,
  parseStorySceneCanonRegeneration,
} from '@main/story/story-scene-canon-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';
import type { StorySceneCodexExtractorInput } from '@main/story/story-scene-codex-extraction';
import {
  storyCompletionCanonFactSchema,
  type StoryCompletionCanonFact,
} from '@shared/story-completion';
import type { StorySceneSessionSettings } from '@shared/story-settings';

const directory: StorySceneCodexDirectoryEntry[] = [
  {
    id: 'rule-1',
    refSlug: 'CN_RITUAL_1',
    label: 'Обряд',
    name: 'Цель обряда',
    detail: 'Старая формулировка обряда.',
  },
];

describe('story scene canon extractor', () => {
  describe('parseStorySceneCanonExtraction', () => {
    it('maps a new fact to a create candidate with default status', () => {
      const { facts, rawCount, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [
            {
              name: 'Запрет на ночные отъезды',
              fact: 'Из деревни нельзя уезжать ночью.',
              relation: 'new',
            },
          ],
        }),
        directory,
      );

      expect(facts).toHaveLength(1);
      expect(facts[0]).toMatchObject({
        relation: 'new',
        action: 'create',
        existingEntity: null,
        decision: 'approved',
        result: {
          name: 'Запрет на ночные отъезды',
          label: 'Запрет на ночные отъезды',
          fact: 'Из деревни нельзя уезжать ночью.',
          status: 'принято',
        },
      });
      expect(rawCount).toBe(1);
      expect(keptCount).toBe(1);
    });

    it('maps a refinement matched by refSlug to an update candidate', () => {
      const { facts } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [
            {
              name: 'Цель обряда',
              fact: 'Обряд привязывает Алину к деревне.',
              relation: 'refinement',
              existingRefSlug: 'CN_RITUAL_1',
            },
          ],
        }),
        directory,
      );

      expect(facts[0]).toMatchObject({
        relation: 'refinement',
        action: 'update',
        existingEntity: {
          id: 'rule-1',
          refSlug: 'CN_RITUAL_1',
          label: 'Обряд',
          name: 'Цель обряда',
          fact: 'Старая формулировка обряда.',
        },
      });
    });

    it('skips duplicates matched by name', () => {
      const { facts } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [{ name: 'Цель обряда', relation: 'duplicate', existingName: 'Цель обряда' }],
        }),
        directory,
      );

      expect(facts[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
      expect(facts[0]?.existingEntity?.id).toBe('rule-1');
    });

    it('ignores entries without a name and without fact/summary, parses fenced JSON', () => {
      const { facts, rawCount, keptCount } = parseStorySceneCanonExtraction(
        '```json\n{"facts":[{},{"name":"Тайна старосты","relation":"new"}]}\n```',
        directory,
      );

      // Ф4 (G-B): полностью пустой айтем (ни name, ни fact, ни summary) — строить кандидата не из
      // чего, buildCanonFactCandidate возвращает null. Второй айтем валиден через явный name.
      expect(facts).toHaveLength(1);
      expect(facts[0]?.result.name).toBe('Тайна старосты');
      expect(rawCount).toBe(2);
      expect(keptCount).toBe(1);
    });

    // Ф4 (00plans/story-stress-gripes-plan.md, G-B): «молчаливая схема» — слабая локалка нередко
    // отдаёт факт только через `fact`, без `name`. Раньше это тихо дропало кандидата на schema-парсе
    // (canonExtractionFactSchema требовала name). name теперь опционален, а отсутствующее имя
    // достраивается из fact/summary (короткий срез начала текста).
    it('Ф4 (G-B): falls back to a name built from fact when name is missing', () => {
      const { facts, rawCount, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [
            {
              fact: 'За скупкой домов на Сером мысу стоит компания «Мыс-Инвест».',
              relation: 'new',
            },
          ],
        }),
        directory,
      );

      expect(rawCount).toBe(1);
      expect(keptCount).toBe(1);
      expect(facts).toHaveLength(1);
      expect(facts[0]?.result.name).toBe(
        'За скупкой домов на Сером мысу стоит компания «Мыс-Инвест».',
      );
      expect(facts[0]?.result.fact).toBe(
        'За скупкой домов на Сером мысу стоит компания «Мыс-Инвест».',
      );
    });

    it('Ф4 (G-B): falls back to summary when fact is empty, truncated at a word boundary', () => {
      const longSummary =
        'Юна тайно передала Гордею старую карту маяка, которую хранила её бабушка ещё с довоенных времён и никому прежде не показывала.';
      const { facts, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({ facts: [{ summary: longSummary, relation: 'new' }] }),
        directory,
      );

      expect(keptCount).toBe(1);
      const name = facts[0]?.result.name ?? '';
      // Обрезка по границе слова: не длиннее исходника, заканчивается многоточием, не рвёт слово
      // посреди символа (последний символ до «…» — конец слова исходной строки, не огрызок).
      expect(name.length).toBeLessThan(longSummary.length);
      expect(name.endsWith('…')).toBe(true);
      expect(longSummary.startsWith(name.slice(0, -1).trimEnd())).toBe(true);
    });

    it('Ф4 (G-B): rawCount counts every raw item, keptCount only the built candidates', () => {
      const { facts, rawCount, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [
            { name: 'Факт один', relation: 'new' },
            {},
            { fact: 'Факт из fact-поля без имени.', relation: 'new' },
          ],
        }),
        directory,
      );

      expect(rawCount).toBe(3);
      expect(keptCount).toBe(2);
      expect(facts).toHaveLength(2);
    });

    it('Ф4-доводка (G-B): элемент-строку принимает как {fact} с fallback-именем', () => {
      const { facts, rawCount, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: ['За скупкой домов на мысу стоит компания «Мыс-Инвест».', '   '],
        }),
        directory,
      );

      expect(rawCount).toBe(2);
      expect(keptCount).toBe(1);
      expect(facts[0]!.result.fact).toBe('За скупкой домов на мысу стоит компания «Мыс-Инвест».');
      expect(facts[0]!.result.name.length).toBeGreaterThan(0);
    });

    it('Ф4-доводка (G-B): русифицированные ключи (факт/название/сводка) нормализуются до канонических', () => {
      const { facts, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [
            {
              название: 'Интерес «Мыс-Инвест»',
              факт: 'Компания «Мыс-Инвест» запросила выписки на причал.',
              сводка: 'Раскрыт интерес девелопера к мысу.',
            },
          ],
        }),
        directory,
      );

      expect(keptCount).toBe(1);
      expect(facts[0]!.result.name).toBe('Интерес «Мыс-Инвест»');
      expect(facts[0]!.result.fact).toBe('Компания «Мыс-Инвест» запросила выписки на причал.');
      expect(facts[0]!.result.summary).toBe('Раскрыт интерес девелопера к мысу.');
    });

    it('Ф4-доводка №2 (G-B): null в незаполненных полях не убивает айтем (nullish, не optional)', () => {
      const { facts, keptCount } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [
            {
              name: 'Связь Тимофея с «Мыс-Инвест»',
              label: 'Связь Тимофея с «Мыс-Инвест»',
              summary: 'Тимофей официально подтвердил свою работу на компанию «Мыс-Инвест».',
              fact: 'Тимофей является сотрудником компании «Мыс-Инвест».',
              status: 'принято',
              scope: 'персонажи, организации',
              source: null,
              implications: null,
              contradictions: null,
              relation: null,
              existingRefSlug: null,
              existingName: null,
            },
          ],
        }),
        directory,
      );

      expect(keptCount).toBe(1);
      expect(facts[0]!.result.name).toBe('Связь Тимофея с «Мыс-Инвест»');
      expect(facts[0]!.result.source).toBe('');
      expect(facts[0]!.relation).toBe('new');
    });

    it('Ф4-доводка (G-B): русский алиас не перетирает уже заполненный канонический ключ', () => {
      const { facts } = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [{ fact: 'Каноническое значение.', факт: 'Алиасное значение.', relation: 'new' }],
        }),
        directory,
      );

      expect(facts[0]!.result.fact).toBe('Каноническое значение.');
    });
  });

  describe('buildStorySceneCanonExtractionPrompt', () => {
    it('includes the existing canon directory, scene context, and JSON format', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({ sceneSummary: 'Алина проходит обряд.' }),
        directory,
      });

      expect(prompt).toContain('Цель обряда (CN_RITUAL_1)');
      expect(prompt).toContain('Алина проходит обряд.');
      expect(prompt).toContain('"relation":"new"');
      expect(prompt).toContain('Сводки чекпоинтов:');
    });

    it('Fix 9: разрешает мягкий канон (устойчивые обстоятельства), а не только незыблемые правила', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({ request: extractorInput(), directory });

      expect(prompt).toContain('устойчивые обстоятельства мира');
    });

    it('adds the user instruction line when provided', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({ instructions: 'Сфокусируйся на тайнах.' }),
        directory,
      });

      expect(prompt).toContain('Дополнительная инструкция пользователя: Сфокусируйся на тайнах.');
    });

    it('Fix 9 качество: без canonEvents строит холодный промпт (fallback)', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({ request: extractorInput(), directory });

      expect(prompt).toContain('Извлеки из завершенной сцены новые и уточняющие факты канона.');
      expect(prompt).not.toContain('Тебе даны СОБЫТИЯ завершённой сцены');
      expect(prompt).not.toContain('События сцены:');
    });

    it('Fix 9 качество: с canonEvents строит деривационный промпт с нумерованным списком событий', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({
          canonEvents: [
            { summary: 'Гордей рассказал, что Осип сам погасил свет.' },
            { summary: 'Лика решила плыть к островам одна.' },
          ],
        }),
        directory,
      });

      expect(prompt).toContain('Тебе даны СОБЫТИЯ завершённой сцены');
      expect(prompt).toContain('Выведи из них устойчивые ФАКТЫ');
      expect(prompt).toContain('События сцены:');
      expect(prompt).toContain('1. Гордей рассказал, что Осип сам погасил свет.');
      expect(prompt).toContain('2. Лика решила плыть к островам одна.');
      // Общий хвост (relation/status/JSON-формат/существующие факты) сохраняется и в дериве.
      expect(prompt).toContain('"relation":"new"');
      expect(prompt).toContain('Цель обряда (CN_RITUAL_1)');
      expect(prompt).not.toContain('Извлеки из завершенной сцены новые и уточняющие факты канона.');
    });

    // Ф4 (00plans/story-stress-gripes-plan.md, G-B): «кап-голодание» — деривация раньше была
    // ограничена ТОЛЬКО перечисленным списком событий (капнутых Ф1), хотя сводки чекпоинтов/итог
    // сцены уже есть ниже в промпте. Инструкция теперь явно велит смотреть и туда.
    it('Ф4 (G-B): деривационный промпт велит выводить факты И из сводок сцены, не только из событий', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({
          canonEvents: [{ summary: 'Гордей рассказал, что Осип сам погасил свет.' }],
        }),
        directory,
      });

      expect(prompt).toContain('из событий И из сводок сцены');
      expect(prompt).toContain('Смотри также на сводки сцены');
    });

    // Ф4 (G-B): явный пример РАСКРЫТИЯ — самый частый источник canonFacts=0 на reveal-насыщенных
    // сценах (модель уверенно даёт событие «X раскрыл, что Y», но не решается вывести из него факт).
    it('Ф4 (G-B): деривационный промпт содержит явный пример раскрытия', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({
          canonEvents: [{ summary: 'Гордей рассказал, что Осип сам погасил свет.' }],
        }),
        directory,
      });

      expect(prompt).toContain('Пример РАСКРЫТИЯ');
      expect(prompt).toContain('раскрыла, что за скупкой домов');
    });

    // Ф4 (00plans/story-h-gripes-plan.md, H-D): «факт-пересказ события» — явный анти-пример
    // («заключили союз» → «Существует союз…») и правило про совпадающий головной глагол.
    it('Ф4 (H-D): деривационный промпт содержит анти-пример пересказа события и правило про глагол', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({
          canonEvents: [{ summary: 'Гордей рассказал, что Осип сам погасил свет.' }],
        }),
        directory,
      });

      expect(prompt).toContain('Пример ПЕРЕСКАЗА');
      expect(prompt).toContain('заключили союз для защиты маяка');
      expect(prompt).toContain('Существует союз Лики, Марты и Гордея');
      expect(prompt).toContain('того же глагола действия, что и событие');
    });
  });

  describe('parseStorySceneCanonRegeneration', () => {
    it('updates result fields and keeps update action for a matched candidate', () => {
      const regenerated = parseStorySceneCanonRegeneration(
        JSON.stringify({
          fact: {
            name: 'Цель обряда',
            fact: 'Новая формулировка обряда.',
            status: 'гипотеза',
            relation: 'refinement',
          },
        }),
        matchedCandidate(),
      );

      expect(regenerated).toMatchObject({
        relation: 'refinement',
        action: 'update',
        result: { name: 'Цель обряда', fact: 'Новая формулировка обряда.', status: 'гипотеза' },
      });
    });

    it('keeps a new candidate creatable even if the model suggests refinement', () => {
      const regenerated = parseStorySceneCanonRegeneration(
        JSON.stringify({ name: 'Новый факт', fact: 'Свежий факт.', relation: 'refinement' }),
        newCandidate(),
      );

      expect(regenerated).toMatchObject({ relation: 'new', action: 'create' });
    });

    it('falls back to the candidate draft when JSON is unusable', () => {
      const regenerated = parseStorySceneCanonRegeneration('not json {', matchedCandidate());

      expect(regenerated.result.fact).toBe('Старая формулировка обряда.');
      expect(regenerated.action).toBe('update');
    });
  });

  describe('buildStorySceneCanonRegeneratePrompt', () => {
    it('includes the current draft, existing entity, and instruction', () => {
      const prompt = buildStorySceneCanonRegeneratePrompt({
        ...extractorInput({ instructions: 'Сделай факт строже.' }),
        candidate: matchedCandidate(),
      });

      expect(prompt).toContain('Текущий черновик факта:');
      expect(prompt).toContain('Существующая запись канона: Цель обряда');
      expect(prompt).toContain('Дополнительная инструкция пользователя: Сделай факт строже.');
    });
  });
});

function matchedCandidate(): StoryCompletionCanonFact {
  return storyCompletionCanonFactSchema.parse({
    id: 'fact-1',
    relation: 'refinement',
    action: 'update',
    existingEntity: {
      id: 'rule-1',
      refSlug: 'CN_RITUAL_1',
      label: 'Обряд',
      name: 'Цель обряда',
      fact: 'Старая запись.',
    },
    result: {
      name: 'Цель обряда',
      label: 'Цель обряда',
      fact: 'Старая формулировка обряда.',
      status: 'секрет',
    },
    decision: 'approved',
  });
}

function newCandidate(): StoryCompletionCanonFact {
  return storyCompletionCanonFactSchema.parse({
    id: 'fact-2',
    relation: 'new',
    action: 'create',
    existingEntity: null,
    result: { name: 'Новый факт', label: 'Новый факт', fact: 'Старый текст.' },
    decision: 'approved',
  });
}

function extractorInput(
  overrides: Partial<StorySceneCodexExtractorInput> = {},
): StorySceneCodexExtractorInput {
  return {
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    sessionTitle: 'Обряд деревни',
    storySettings: storySettings(),
    checkpointSummaries: [{ id: 'checkpoint-1', content: 'Деревня готовит обряд.' }],
    sceneSummary: 'Итог сцены.',
    ...overrides,
  };
}

function storySettings(): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'completed',
    preparationRequired: false,
  };
}
