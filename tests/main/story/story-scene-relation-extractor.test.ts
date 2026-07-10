import { describe, expect, it } from 'vitest';
import type { StoryRelationRow } from '@main/db/schema';
import {
  buildStorySceneRelationExtractionPrompt,
  buildStorySceneRelationRegeneratePrompt,
  parseStorySceneRelationExtraction,
  parseStorySceneRelationRegeneration,
} from '@main/story/story-scene-relation-extractor';
import type {
  StorySceneCodexDirectoryEntry,
  StorySceneCodexExtractorInput,
} from '@main/story/story-scene-codex-extraction';
import type { StoryCompletionRelationChange } from '@shared/story-completion';
import type { StorySceneSessionSettings } from '@shared/story-settings';

const directory: StorySceneCodexDirectoryEntry[] = [
  { id: 'anna', refSlug: 'CH_ANNA', label: 'Anna', name: 'Анна', detail: '' },
  { id: 'ben', refSlug: 'CH_BEN', label: 'Ben', name: 'Бен', detail: '' },
];

describe('parseStorySceneRelationExtraction', () => {
  it('resolves endpoints and classifies a new relation', () => {
    const raw = JSON.stringify({
      relations: [
        {
          source: 'Анна',
          target: 'Бен',
          relationType: 'союзник',
          strength: 3,
          visibility: 'assistant-visible',
          note: 'Сражались бок о бок.',
          relation: 'new',
        },
      ],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, []);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      relation: 'new',
      action: 'create',
      existingRelation: null,
      result: {
        sourceEntityId: 'anna',
        targetEntityId: 'ben',
        relationType: 'союзник',
        // Экстрактор не извлекает reach: новые связи мирознаемы по умолчанию (strength/visibility из
        // вывода модели игнорируются).
        reachJson: { all: true, holders: [] },
        note: 'Сражались бок о бок.',
      },
    });
  });

  it('matches an existing relation by source→target→type and classifies as update', () => {
    const existing: StoryRelationRow[] = [
      relationRow({
        id: 'rel-1',
        source_entity_id: 'anna',
        target_entity_id: 'ben',
        relation_type: 'союзник',
        strength: 2,
      }),
    ];
    const raw = JSON.stringify({
      relations: [{ source: 'CH_ANNA', target: 'CH_BEN', relationType: 'Союзник', strength: 5 }],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, existing);

    expect(changes[0]).toMatchObject({
      relation: 'refinement',
      action: 'update',
      existingRelation: { id: 'rel-1', relationType: 'союзник' },
      result: { sourceEntityId: 'anna', targetEntityId: 'ben' },
    });
  });

  it('Fix 11: matches an existing relation by directed pair even when the model drifts the type-word', () => {
    const existing: StoryRelationRow[] = [
      relationRow({ id: 'rel-1', source_entity_id: 'anna', target_entity_id: 'ben', relation_type: 'союзник' }),
    ];
    // Модель эмитит ДРУГОЙ тип на ту же направленную пару (раньше тройка не совпадала → create/дубль).
    const raw = JSON.stringify({
      relations: [{ source: 'Анна', target: 'Бен', relationType: 'наследник', note: 'Бен — наследник Анны.', relation: 'new' }],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, existing);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      relation: 'refinement',
      action: 'update',
      existingRelation: { id: 'rel-1' },
      result: { sourceEntityId: 'anna', targetEntityId: 'ben', relationType: 'наследник' },
    });
  });

  it('Fix 11: collapses multiple candidates for the same directed pair into one (keeps the last)', () => {
    const raw = JSON.stringify({
      relations: [
        { source: 'Анна', target: 'Бен', relationType: 'союзник', note: 'Союзники.', relation: 'new' },
        { source: 'Анна', target: 'Бен', relationType: 'наследник', note: 'Бен — наследник.', relation: 'new' },
      ],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, []);

    expect(changes).toHaveLength(1);
    expect(changes[0]?.result).toMatchObject({
      sourceEntityId: 'anna',
      targetEntityId: 'ben',
      relationType: 'наследник',
    });
  });

  it('Fix 11: keeps A→B and B→A as separate directed relations (bidirectional = two sides)', () => {
    const raw = JSON.stringify({
      relations: [
        { source: 'Анна', target: 'Бен', relationType: 'наставник', note: 'Анна учит Бена.', relation: 'new' },
        { source: 'Бен', target: 'Анна', relationType: 'ученик', note: 'Бен учится у Анны.', relation: 'new' },
      ],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, []);

    expect(changes).toHaveLength(2);
  });

  it('skips relations whose endpoints do not resolve to known entities', () => {
    const raw = JSON.stringify({
      relations: [
        { source: 'Анна', target: 'Призрак', relationType: 'боится', relation: 'new' },
        { source: 'Анна', target: 'Анна', relationType: 'сам с собой', relation: 'new' },
      ],
    });

    expect(parseStorySceneRelationExtraction(raw, directory, [])).toEqual([]);
  });

  it('drops a candidate whose relationType is a service delta word (local-model bug: writes the delta kind into relationType instead of the content type)', () => {
    // Живой баг: модель пишет вид дельты (new/refinement/evolution/duplicate/conflict) и в
    // relationType, и в relation — при этом note остаётся содержательным. Связь без содержательного
    // типа бессмысленна в кодексе — note не спасает, кандидат отбрасывается целиком.
    const raw = JSON.stringify({
      relations: [
        {
          source: 'Анна',
          target: 'Бен',
          relationType: 'evolution',
          note: 'Анна теперь доверяет Бену после боя.',
          relation: 'evolution',
        },
      ],
    });

    expect(parseStorySceneRelationExtraction(raw, directory, [])).toEqual([]);
  });

  it('drops a candidate whose relationType is a service delta word regardless of casing', () => {
    const raw = JSON.stringify({
      relations: [
        { source: 'Анна', target: 'Бен', relationType: 'New', note: 'x', relation: 'new' },
      ],
    });

    expect(parseStorySceneRelationExtraction(raw, directory, [])).toEqual([]);
  });

  it('null in optional fields (note, relation) does not kill the item (nullish, not optional)', () => {
    const raw = JSON.stringify({
      relations: [
        { source: 'Анна', target: 'Бен', relationType: 'союзник', note: null, relation: null },
      ],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, []);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      relation: 'new',
      action: 'create',
      existingRelation: null,
      result: { sourceEntityId: 'anna', targetEntityId: 'ben', relationType: 'союзник', note: '' },
    });
  });
});

describe('parseStorySceneRelationRegeneration', () => {
  it('rewrites prose fields, keeps fixed endpoints, and reclassifies as new when unmatched', () => {
    const raw = JSON.stringify({
      change: {
        relationType: 'соперник',
        strength: 7,
        visibility: 'user-visible',
        note: 'Поссорились из-за наследства.',
        relation: 'refinement',
      },
    });

    const regenerated = parseStorySceneRelationRegeneration(raw, relationCandidate());

    expect(regenerated).toMatchObject({
      relation: 'new',
      action: 'create',
      result: {
        sourceEntityId: 'anna',
        targetEntityId: 'ben',
        relationType: 'соперник',
        note: 'Поссорились из-за наследства.',
      },
    });
  });

  it('falls back to the candidate draft when JSON is unusable', () => {
    const regenerated = parseStorySceneRelationRegeneration('not json {', relationCandidate());

    expect(regenerated.result.relationType).toBe('союзник');
    expect(regenerated.result.reachJson).toEqual({ all: true, holders: [] });
    expect(regenerated.action).toBe('create');
  });

  it('ignores a service delta word in the regenerated relationType and keeps the candidate type, but still applies the new note (regression: local-model bug)', () => {
    // В отличие от первичной экстракции, у регенерации уже есть валидный исходный тип
    // (candidate.result.relationType) — служебное слово в новом relationType не повод отбрасывать
    // весь кандидат, достаточно проигнорировать испорченное поле и откатиться на исходный тип.
    const raw = JSON.stringify({
      change: {
        relationType: 'refinement',
        note: 'Обновлённая нейтральная сводка связи.',
        relation: 'refinement',
      },
    });

    const regenerated = parseStorySceneRelationRegeneration(raw, relationCandidate());

    expect(regenerated.result.relationType).toBe('союзник');
    expect(regenerated.result.note).toBe('Обновлённая нейтральная сводка связи.');
  });
});

describe('buildStorySceneRelationExtractionPrompt', () => {
  it('forbids the model from writing a service delta word into relationType', () => {
    const prompt = buildStorySceneRelationExtractionPrompt({
      request: extractorInput(),
      directory,
    });

    expect(prompt).toContain(
      'relationType — содержательный тип отношения (союзник, друг, наставник, враг…). ' +
        'НИКОГДА не пиши в relationType служебные слова new/refinement/evolution/duplicate/conflict ' +
        '— им место только в поле relation.',
    );
  });
});

describe('buildStorySceneRelationRegeneratePrompt', () => {
  it('forbids the model from writing a service delta word into relationType too', () => {
    const prompt = buildStorySceneRelationRegeneratePrompt({
      ...extractorInput(),
      candidate: relationCandidate(),
    });

    expect(prompt).toContain(
      'relationType — содержательный тип отношения (союзник, друг, наставник, враг…). ' +
        'НИКОГДА не пиши в relationType служебные слова new/refinement/evolution/duplicate/conflict ' +
        '— им место только в поле relation.',
    );
  });
});

function relationCandidate(): StoryCompletionRelationChange {
  return {
    id: 'rel-change-1',
    relation: 'new',
    action: 'create',
    existingRelation: null,
    result: {
      sourceEntityId: 'anna',
      targetEntityId: 'ben',
      sourceLabel: 'Анна',
      targetLabel: 'Бен',
      relationType: 'союзник',
      reachJson: { all: true, holders: [] },
      note: 'Сражались бок о бок.',
    },
    decision: 'approved',
  };
}

function relationRow(overrides: Partial<StoryRelationRow>): StoryRelationRow {
  return {
    id: 'rel-x',
    project_id: 'project-1',
    source_entity_id: 'anna',
    target_entity_id: 'ben',
    relation_type: 'союзник',
    status: 'active',
    reach_json: { all: true, holders: [] },
    attributes_json: {},
    created_at: '2026-06-18T10:00:00.000Z',
    updated_at: '2026-06-18T10:00:00.000Z',
    ...overrides,
  } as StoryRelationRow;
}

function extractorInput(
  overrides: Partial<StorySceneCodexExtractorInput> = {},
): StorySceneCodexExtractorInput {
  return {
    projectId: 'project-1',
    sessionId: 'session-1',
    sessionTitle: 'Сцена у брода',
    storySettings: storySettings(),
    checkpointSummaries: [{ id: 'checkpoint-1', content: 'Анна и Бен сражались бок о бок.' }],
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
