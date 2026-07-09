// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneCanonEventExtractionPrompt,
  parseStorySceneCanonEventExtraction,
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
      const events = parseStorySceneCanonEventExtraction(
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
    });

    it('resolves entityLinks by name to entityId and drops unresolved links', () => {
      const events = parseStorySceneCanonEventExtraction(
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
      const events = parseStorySceneCanonEventExtraction(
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
      const events = parseStorySceneCanonEventExtraction(
        JSON.stringify({
          events: [{ summary: '' }, { storyTime: 'утро' }, { summary: 'Годное событие.' }],
        }),
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]?.summary).toBe('Годное событие.');
    });

    it('parses fenced JSON and falls back to alternate array keys', () => {
      const events = parseStorySceneCanonEventExtraction(
        '```json\n{"canonEvents":[{"summary":"Событие в другом ключе."}]}\n```',
        directory,
      );

      expect(events).toHaveLength(1);
      expect(events[0]?.summary).toBe('Событие в другом ключе.');
    });

    it('Fix 9 качество: caps events at STORY_CANON_EVENT_MAX even when the model returns more', () => {
      const rawEvents = Array.from({ length: 10 }, (_, index) => ({
        summary: `Событие номер ${index + 1}.`,
      }));
      const events = parseStorySceneCanonEventExtraction(
        JSON.stringify({ events: rawEvents }),
        directory,
      );

      expect(STORY_CANON_EVENT_MAX).toBe(6);
      expect(events).toHaveLength(STORY_CANON_EVENT_MAX);
      expect(events[0]?.summary).toBe('Событие номер 1.');
      expect(events[5]?.summary).toBe('Событие номер 6.');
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

    it('Fix 9 качество: просит только ключевые вехи, не летопись, кап ≤6', () => {
      const prompt = buildStorySceneCanonEventExtractionPrompt({
        request: extractorInput(),
        directory,
      });

      expect(prompt).toContain('КЛЮЧЕВЫЕ вехи');
      expect(prompt).toContain('НЕ более 6');
      expect(prompt).not.toContain('не более 12 событий');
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
