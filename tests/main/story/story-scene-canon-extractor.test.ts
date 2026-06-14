// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneCanonExtractionPrompt,
  parseStorySceneCanonExtraction,
} from '@main/story/story-scene-canon-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';
import type { StorySceneCodexExtractorInput } from '@main/story/story-scene-codex-extraction';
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
      const facts = parseStorySceneCanonExtraction(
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
    });

    it('maps a refinement matched by refSlug to an update candidate', () => {
      const facts = parseStorySceneCanonExtraction(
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
      const facts = parseStorySceneCanonExtraction(
        JSON.stringify({
          facts: [{ name: 'Цель обряда', relation: 'duplicate', existingName: 'Цель обряда' }],
        }),
        directory,
      );

      expect(facts[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
      expect(facts[0]?.existingEntity?.id).toBe('rule-1');
    });

    it('ignores entries without a name and parses fenced JSON', () => {
      const facts = parseStorySceneCanonExtraction(
        '```json\n{"facts":[{"fact":"без имени"},{"name":"Тайна старосты","relation":"new"}]}\n```',
        directory,
      );

      expect(facts).toHaveLength(1);
      expect(facts[0]?.result.name).toBe('Тайна старосты');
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

    it('adds the user instruction line when provided', () => {
      const prompt = buildStorySceneCanonExtractionPrompt({
        request: extractorInput({ instructions: 'Сфокусируйся на тайнах.' }),
        directory,
      });

      expect(prompt).toContain('Дополнительная инструкция пользователя: Сфокусируйся на тайнах.');
    });
  });
});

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
