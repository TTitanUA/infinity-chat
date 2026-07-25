// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneCanonEventExtractionPrompt,
  parseStorySceneCanonEventExtraction,
  resolveStoryCanonEventMax,
  STORY_CANON_EVENT_MAX,
} from '@main/story/story-scene-canon-event-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';
import type { StorySceneCodexExtractorInput } from '@main/story/story-scene-codex-extraction';
import type { StorySceneSessionSettings } from '@shared/story-settings';

const directory: StorySceneCodexDirectoryEntry[] = [
  {
    id: 'character-lika',
    refSlug: 'CH_LIKA_1',
    label: 'Смотрительница маяка',
    name: 'Лика',
    detail: '',
  },
  {
    id: 'location-lighthouse',
    refSlug: 'LOC_LIGHTHOUSE_1',
    label: 'Маяк',
    name: 'Серый мыс',
    detail: '',
  },
];

describe('story scene canon event extractor', () => {
  describe('parseStorySceneCanonEventExtraction', () => {
    it('builds an event from valid JSON with summary and storyTime', () => {
      const { events, droppedCount } = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [
            {
              summary: 'Лика ушла на маяк в одиночку.',
              storyTime: 'вечер того же дня',
              entities: [],
            },
          ],
        }),
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        summary: 'Лика ушла на маяк в одиночку.',
        storyTime: 'вечер того же дня',
        sceneKey: null,
        decision: 'approved',
        entityLinks: [],
      });
      expect(events[0]?.sourceEventId).toBeUndefined();
      expect(droppedCount).toBe(0);
    });

    it('resolves entityLinks by name to entityId and drops unresolved links', () => {
      const { events } = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [
            {
              summary: 'Лика встретила незнакомца у маяка.',
              entities: [
                { entity: 'Лика', role: 'инициатор' },
                { entity: 'Серый мыс', role: 'место' },
                { entity: 'Незнакомец', role: 'свидетель' },
              ],
            },
          ],
        }),
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]?.entityLinks).toEqual([
        { entityId: 'character-lika', role: 'инициатор' },
        { entityId: 'location-lighthouse', role: 'место' },
      ]);
    });

    it('dedups entityLinks by entityId', () => {
      const { events } = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [
            {
              summary: 'Лика дважды упомянута в одном событии.',
              entities: [
                { entity: 'Лика', role: 'инициатор' },
                { entity: 'CH_LIKA_1', role: 'дубликат' },
              ],
            },
          ],
        }),
        directory,
      );

      expect(events[0]?.entityLinks).toHaveLength(1);
      expect(events[0]?.entityLinks[0]?.entityId).toBe('character-lika');
    });

    it('skips events with an empty or missing summary', () => {
      const { events } = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [{ summary: '' }, { storyTime: 'утро' }, { summary: 'Годное событие.' }],
        }),
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]?.summary).toBe('Годное событие.');
    });

    it('parses fenced JSON and falls back to alternate array keys', () => {
      const { events } = parseStorySceneCanonEventExtraction(
        '```json\n{"canonEvents":[{"summary":"Событие в другом ключе."}]}\n```',
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]?.summary).toBe('Событие в другом ключе.');
    });

    it('Fix 9 качество: caps events at STORY_CANON_EVENT_MAX (default) even when the model returns more', () => {
      const rawEvents = Array.from({ length: 10 }, (_, index) => ({
        summary: `Событие номер ${index + 1}.`,
      }));
      const { events, droppedCount } = parseStorySceneCanonEventExtraction(
        JSON.stringify({ events: rawEvents }),
        directory,
      );

      expect(STORY_CANON_EVENT_MAX).toBe(6);
      expect(events).toHaveLength(STORY_CANON_EVENT_MAX);
      expect(events[0]?.summary).toBe('Событие номер 1.');
      expect(events[5]?.summary).toBe('Событие номер 6.');
      // Ф1 (00plans/story-stress-gripes-plan.md, G-E): срез хвоста больше не молчит — droppedCount
      // несёт сколько валидных событий не влезло сверх капа (10 распознанных − 6 капа = 4).
      expect(droppedCount).toBe(4);
    });

    it('Ф1 (G-E): respects an explicit max argument instead of the STORY_CANON_EVENT_MAX default', () => {
      const rawEvents = Array.from({ length: 10 }, (_, index) => ({
        summary: `Событие номер ${index + 1}.`,
      }));
      const { events, droppedCount } = parseStorySceneCanonEventExtraction(
        JSON.stringify({ events: rawEvents }),
        directory,
        8,
      );

      expect(events).toHaveLength(8);
      expect(events[7]?.summary).toBe('Событие номер 8.');
      expect(droppedCount).toBe(2);
    });

    it('Ф1 (G-E): droppedCount остаётся 0, когда валидных событий меньше или равно капу', () => {
      const { events, droppedCount } = parseStorySceneCanonEventExtraction(
        JSON.stringify({ events: [{ summary: 'Единственное событие.' }] }),
        directory,
        6,
      );

      expect(events).toHaveLength(1);
      expect(droppedCount).toBe(0);
    });

    it('null in optional fields (storyTime, entity, role) does not kill the item — null entity drops like empty, null role falls back to "участник" (nullish, not optional)', () => {
      const { events, droppedCount } = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [
            {
              summary: 'Лика встретила незнакомца у маяка.',
              storyTime: null,
              entities: [
                { entity: 'Лика', role: null },
                { entity: null, role: 'свидетель' },
              ],
            },
          ],
        }),
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        summary: 'Лика встретила незнакомца у маяка.',
        storyTime: null,
        entityLinks: [{ entityId: 'character-lika', role: 'участник' }],
      });
      expect(droppedCount).toBe(0);
    });
  });

  // 0049: у кандидата-события есть охват знания. Дефолт вызова — мирознаемо (обратная совместимость),
  // боевой путь всегда передаёт свидетелей сцены, выведенных из её состава.
  describe('reach охвата знания события', () => {
    it('по умолчанию (вызов без reach) событие мирознаемо — прежнее поведение', () => {
      const { events } = parseStorySceneCanonEventExtraction(
        JSON.stringify({ events: [{ summary: 'Маяк потух на рассвете.' }] }),
        directory,
      );

      expect(events[0]?.reachJson).toEqual({ all: true, holders: [] });
    });

    it('переданный reach свидетелей сцены попадает в КАЖДЫЙ кандидат', () => {
      const { events } = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [
            { summary: 'Лика предложила скрыть правду.' },
            { summary: 'Лика ушла на маяк.' },
          ],
        }),
        directory,
        STORY_CANON_EVENT_MAX,
        { all: false, holders: ['character-lika', 'character-miron'] },
      );

      expect(events).toHaveLength(2);
      for (const event of events) {
        expect(event.reachJson).toEqual({
          all: false,
          holders: ['character-lika', 'character-miron'],
        });
      }
    });
  });

  describe('resolveStoryCanonEventMax', () => {
    it('Ф1 (G-E): undefined turnCount → дефолт STORY_CANON_EVENT_MAX (6)', () => {
      expect(resolveStoryCanonEventMax(undefined)).toBe(6);
    });

    it('Ф1 (G-E): короткая сцена (5 ходов) остаётся на нижней границе (6)', () => {
      expect(resolveStoryCanonEventMax(5)).toBe(6);
    });

    it('Ф1 (G-E): сцена на 30 ходов поднимает кап до 8 (ceil(30/4))', () => {
      expect(resolveStoryCanonEventMax(30)).toBe(8);
    });

    it('Ф1 (G-E): сцена на 48+ ходов упирается в потолок 12', () => {
      expect(resolveStoryCanonEventMax(48)).toBe(12);
      expect(resolveStoryCanonEventMax(200)).toBe(12);
    });

    it('Ф1 (G-E): невалидный turnCount (отрицательный, NaN) → дефолт STORY_CANON_EVENT_MAX', () => {
      expect(resolveStoryCanonEventMax(-1)).toBe(6);
      expect(resolveStoryCanonEventMax(Number.NaN)).toBe(6);
    });

    it('Ф1 (G-E): turnCount 0 (сцена ещё не игралась) → дефолт STORY_CANON_EVENT_MAX', () => {
      expect(resolveStoryCanonEventMax(0)).toBe(6);
    });
  });

  describe('buildStorySceneCanonEventExtractionPrompt', () => {
    it('includes the scene context, entity directory, and JSON format', () => {
      const prompt = buildStorySceneCanonEventExtractionPrompt({
        request: extractorInput({ sceneSummary: 'Лика уходит на маяк одна.' }),
        directory,
      });

      expect(prompt).toContain('Лика уходит на маяк одна.');
      expect(prompt).toContain('Лика (CH_LIKA_1)');
      expect(prompt).toContain('Серый мыс (LOC_LIGHTHOUSE_1)');
      expect(prompt).toContain('Сводки чекпоинтов:');
      expect(prompt).toContain('{"events":[{"summary":');
      expect(prompt).toContain('Не возвращай персонажей, факты канона, связи или сюжетные линии');
    });

    it('adds the user instruction line when provided', () => {
      const prompt = buildStorySceneCanonEventExtractionPrompt({
        request: extractorInput({ instructions: 'Сфокусируйся на маяке.' }),
        directory,
      });

      expect(prompt).toContain('Дополнительная инструкция пользователя: Сфокусируйся на маяке.');
    });

    it('Fix 9 качество: просит только ключевые вехи, не летопись, кап ≤6 по умолчанию', () => {
      const prompt = buildStorySceneCanonEventExtractionPrompt({
        request: extractorInput(),
        directory,
      });

      expect(prompt).toContain('КЛЮЧЕВЫЕ вехи');
      expect(prompt).toContain('НЕ более 6');
      expect(prompt).not.toContain('не более 12 событий');
    });

    it('Ф1 (G-E): кап в промпте растёт вместе с turnCount — промпт и код-срез синхронны', () => {
      const prompt = buildStorySceneCanonEventExtractionPrompt({
        request: extractorInput({ turnCount: 30 }),
        directory,
      });

      expect(prompt).toContain('НЕ более 8');
      expect(prompt).not.toContain('НЕ более 6');
    });
  });
});

function extractorInput(
  overrides: Partial<StorySceneCodexExtractorInput> = {},
): StorySceneCodexExtractorInput {
  return {
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    sessionTitle: 'Маяк на Сером мысу',
    storySettings: storySettings(),
    checkpointSummaries: [{ id: 'checkpoint-1', content: 'Лика готовится подняться на маяк.' }],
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
