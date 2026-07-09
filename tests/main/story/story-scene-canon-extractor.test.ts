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
