// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneStorylineExtractionPrompt,
  buildStorySceneStorylineRegeneratePrompt,
  parseStorySceneStorylineExtraction,
  parseStorySceneStorylineRegeneration,
} from '@main/story/story-scene-storyline-extractor';
import type {
  StorySceneCodexDirectoryEntry,
  StorySceneCodexExtractorInput,
} from '@main/story/story-scene-codex-extraction';
import {
  storyCompletionStorylineUpdateSchema,
  type StoryCompletionStorylineUpdate,
} from '@shared/story-completion';
import type { StorySceneSessionSettings } from '@shared/story-settings';

const directory: StorySceneCodexDirectoryEntry[] = [
  {
    id: 'quest-1',
    refSlug: 'QS_VILLAGE_1',
    label: 'Деревня',
    name: 'Обряд деревни',
    detail: 'активна',
  },
];

describe('story scene storyline extractor', () => {
  describe('parseStorySceneStorylineExtraction', () => {
    it('maps a new storyline to a create candidate with default state', () => {
      const storylines = parseStorySceneStorylineExtraction(
        JSON.stringify({
          storylines: [
            {
              name: 'Тайна колодца',
              dramatic_question: 'Что скрывает колодец?',
              relation: 'new',
            },
          ],
        }),
        directory,
      );

      expect(storylines).toHaveLength(1);
      expect(storylines[0]).toMatchObject({
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Тайна колодца',
          label: 'Тайна колодца',
          dramatic_question: 'Что скрывает колодец?',
          state: 'активна',
        },
      });
    });

    it('maps an evolution matched by refSlug to an update candidate', () => {
      const storylines = parseStorySceneStorylineExtraction(
        JSON.stringify({
          storylines: [
            {
              name: 'Обряд деревни',
              state: 'кульминация',
              relation: 'evolution',
              existingRefSlug: 'QS_VILLAGE_1',
            },
          ],
        }),
        directory,
      );

      expect(storylines[0]).toMatchObject({
        relation: 'evolution',
        action: 'update',
        existingEntity: {
          id: 'quest-1',
          refSlug: 'QS_VILLAGE_1',
          name: 'Обряд деревни',
          state: 'активна',
        },
        result: { state: 'кульминация' },
      });
    });

    it('skips duplicates matched by name', () => {
      const storylines = parseStorySceneStorylineExtraction(
        JSON.stringify({
          storylines: [{ name: 'Обряд деревни', relation: 'duplicate', existingName: 'Обряд деревни' }],
        }),
        directory,
      );

      expect(storylines[0]).toMatchObject({ relation: 'duplicate', action: 'skip' });
    });

    it('null in optional string fields does not kill the item (nullish, not optional)', () => {
      const storylines = parseStorySceneStorylineExtraction(
        JSON.stringify({
          storylines: [
            {
              name: 'Тайна колодца',
              label: null,
              summary: null,
              dramatic_question: 'Что скрывает колодец?',
              engine: null,
              stakes: null,
              entry_point: null,
              beats: null,
              resolution_options: null,
              related_entities: null,
              state: null,
              relation: null,
              existingRefSlug: null,
              existingName: null,
            },
          ],
        }),
        directory,
      );

      expect(storylines).toHaveLength(1);
      expect(storylines[0]).toMatchObject({
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Тайна колодца',
          label: 'Тайна колодца',
          dramatic_question: 'Что скрывает колодец?',
          state: 'активна',
        },
      });
    });
  });

  describe('buildStorySceneStorylineExtractionPrompt', () => {
    it('includes the existing storyline directory and JSON format', () => {
      const prompt = buildStorySceneStorylineExtractionPrompt({
        request: extractorInput({ sceneSummary: 'Деревня приближается к развязке обряда.' }),
        directory,
      });

      expect(prompt).toContain('Обряд деревни (QS_VILLAGE_1)');
      expect(prompt).toContain('Деревня приближается к развязке обряда.');
      expect(prompt).toContain('"relation":"new"');
      expect(prompt).toContain('Существующие сюжетные линии:');
    });
  });

  describe('parseStorySceneStorylineRegeneration', () => {
    it('updates result fields and keeps an evolution update for a matched candidate', () => {
      const regenerated = parseStorySceneStorylineRegeneration(
        JSON.stringify({
          storyline: {
            name: 'Обряд деревни',
            state: 'кульминация',
            stakes: 'свобода против принадлежности',
            relation: 'evolution',
          },
        }),
        matchedCandidate(),
      );

      expect(regenerated).toMatchObject({
        relation: 'evolution',
        action: 'update',
        result: { state: 'кульминация', stakes: 'свобода против принадлежности' },
      });
    });

    it('falls back to the candidate draft when JSON is unusable', () => {
      const regenerated = parseStorySceneStorylineRegeneration('nope', matchedCandidate());

      expect(regenerated.result.state).toBe('активна');
      expect(regenerated.action).toBe('update');
    });
  });

  describe('buildStorySceneStorylineRegeneratePrompt', () => {
    it('includes the current draft, existing line, and instruction', () => {
      const prompt = buildStorySceneStorylineRegeneratePrompt({
        ...extractorInput({ instructions: 'Подчеркни ставки.' }),
        candidate: matchedCandidate(),
      });

      expect(prompt).toContain('Текущий черновик линии:');
      expect(prompt).toContain('Существующая линия: Обряд деревни');
      expect(prompt).toContain('Дополнительная инструкция пользователя: Подчеркни ставки.');
    });
  });
});

function matchedCandidate(): StoryCompletionStorylineUpdate {
  return storyCompletionStorylineUpdateSchema.parse({
    id: 'line-1',
    relation: 'evolution',
    action: 'update',
    existingEntity: {
      id: 'quest-1',
      refSlug: 'QS_VILLAGE_1',
      label: 'Деревня',
      name: 'Обряд деревни',
      state: 'активна',
    },
    result: {
      name: 'Обряд деревни',
      label: 'Обряд деревни',
      state: 'активна',
      stakes: 'старые ставки',
    },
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
