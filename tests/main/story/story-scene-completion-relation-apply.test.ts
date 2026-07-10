import { describe, expect, it, vi } from 'vitest';
import type { StoryRelationRow } from '@main/db/schema';
import {
  applyStoryCompletionRelationChanges,
  collectCompletionRelationAppliedIds,
  listIncompleteCompletionRelationItems,
  type StoryCompletionRelationApplyDependencies,
} from '@main/story/story-scene-completion-relation-apply';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionRelationChange,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';

const timestamp = '2026-06-18T10:00:00.000Z';

describe('story scene completion relation apply', () => {
  it('creates a relation for an approved new change and logs a create revision', async () => {
    const created = relationRow({ id: 'rel-new' });
    const deps = stubDeps({ createRelation: vi.fn().mockResolvedValue(created) });
    const review = reviewPacket({
      relationChanges: [
        relationChange({ result: relationResult({ note: 'Анна и Бен сражались бок о бок.' }) }),
      ],
    });

    const result = await applyStoryCompletionRelationChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review,
      step: 'all',
    });

    expect(deps.createRelation).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        sourceEntityId: 'anna',
        targetEntityId: 'ben',
        relationType: 'союзник',
        reachJson: { all: true, holders: [] },
        // The model's relation prose is stored as `summary` so the runtime feeds it to NPCs.
        attributes: expect.objectContaining({ summary: 'Анна и Бен сражались бок о бок.' }),
      }),
    );
    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceSceneKey: 'Деревня',
        targetKind: 'relation',
        targetId: 'rel-new',
        op: 'create',
        before: null,
      }),
    );
    expect(result.review.relationChanges[0]?.appliedRelationId).toBe('rel-new');
    expect(result.indexedRelations).toEqual([created]);
    expect(collectCompletionRelationAppliedIds(result.review)).toEqual(['rel-new']);
    // Снимок для истории связи (Ф2b): op + summary + reach, без ординала (его добавит транзакция).
    expect(result.relationHistory).toEqual([
      expect.objectContaining({
        relationId: 'rel-new',
        sourceSessionId: 'session-1',
        sourceSceneKey: 'Деревня',
        op: 'create',
        relationType: 'союзник',
        reachJson: { all: true, holders: [] },
        summary: 'Анна и Бен сражались бок о бок.',
      }),
    ]);
  });

  it('Ф1 (H-A): creates a private relation carrying holders (source + scene witnesses) through to the repo write', async () => {
    // Плейн create-ветку reachJson передаёт как раньше — регресс на holders (дедуп источника со
    // свидетелями сцены остаётся на совести экстрактора; apply лишь честно прокидывает готовый reach).
    const created = relationRow({
      id: 'rel-secret-new',
      reach_json: { all: false, holders: ['anna', 'gordey'] },
    });
    const deps = stubDeps({ createRelation: vi.fn().mockResolvedValue(created) });
    const review = reviewPacket({
      relationChanges: [
        relationChange({
          result: relationResult({
            relationType: 'информатор',
            reachJson: { all: false, holders: ['anna', 'gordey'] },
          }),
        }),
      ],
    });

    const result = await applyStoryCompletionRelationChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Тайная встреча',
      review,
      step: 'all',
    });

    expect(deps.createRelation).toHaveBeenCalledWith(
      expect.objectContaining({ reachJson: { all: false, holders: ['anna', 'gordey'] } }),
    );
    expect(result.relationHistory).toEqual([
      expect.objectContaining({
        relationId: 'rel-secret-new',
        op: 'create',
        reachJson: { all: false, holders: ['anna', 'gordey'] },
      }),
    ]);
  });

  it('updates an existing relation and logs an update revision with the prior slice', async () => {
    const existing = relationRow({ id: 'rel-1', relation_type: 'союзник' });
    const updateRelation = vi.fn().mockResolvedValue(relationRow({ id: 'rel-1' }));
    const deps = stubDeps({
      listRelations: vi.fn().mockResolvedValue([existing]),
      updateRelation,
    });
    const review = reviewPacket({
      relationChanges: [
        relationChange({
          relation: 'refinement',
          action: 'update',
          existingRelation: {
            id: 'rel-1',
            sourceEntityId: 'anna',
            targetEntityId: 'ben',
            relationType: 'союзник',
          },
          result: relationResult(),
        }),
      ],
    });

    const result = await applyStoryCompletionRelationChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review,
      step: 'relations',
    });

    expect(deps.createRelation).not.toHaveBeenCalled();
    // Ф1 (H-A, В1 «стоп-кровь»): update НЕ несёт reachJson вовсе (не только не совпадает со
    // старым значением) — иначе экстрактный refinement рассекречивал бы существующую связь.
    expect(updateRelation).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'rel-1', relationType: 'союзник' }),
    );
    expect(updateRelation.mock.calls[0]?.[0]).not.toHaveProperty('reachJson');
    // История для апдейта: op=update, summary пустой note → null.
    expect(result.relationHistory).toEqual([
      expect.objectContaining({ relationId: 'rel-1', op: 'update', summary: null }),
    ]);
    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        targetKind: 'relation',
        targetId: 'rel-1',
        op: 'update',
        before: expect.objectContaining({
          relation_type: 'союзник',
          reach_json: { all: true, holders: [] },
        }),
      }),
    );
  });

  it('Ф1 (H-A, В1): update never touches an existing secret reach even when the candidate proposes public, and the history snapshot reflects the REAL (unchanged) reach, not the candidate\'s', async () => {
    const existing = relationRow({
      id: 'rel-secret',
      relation_type: 'информатор',
      reach_json: { all: false, holders: ['anna'] },
    });
    // `updateRelation` игнорирует reach (колонку не трогает) — мок эмулирует это, возвращая строку с
    // ПРЕЖНИМ приватным reach_json, даже хотя extractor честно предложил public по умолчанию.
    const updateRelation = vi.fn().mockResolvedValue(
      relationRow({
        id: 'rel-secret',
        relation_type: 'информатор',
        reach_json: { all: false, holders: ['anna'] },
      }),
    );
    const deps = stubDeps({
      listRelations: vi.fn().mockResolvedValue([existing]),
      updateRelation,
    });
    const review = reviewPacket({
      relationChanges: [
        relationChange({
          relation: 'refinement',
          action: 'update',
          existingRelation: {
            id: 'rel-secret',
            sourceEntityId: 'anna',
            targetEntityId: 'ben',
            relationType: 'информатор',
          },
          result: relationResult({
            relationType: 'информатор',
            // Кандидат нёс дефолтный public reach (экстрактор не увидел причин скрывать этот
            // refinement) — но это не должно рассекретить существующую связь.
            reachJson: { all: true, holders: [] },
          }),
        }),
      ],
    });

    const result = await applyStoryCompletionRelationChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Тайная встреча',
      review,
      step: 'relations',
    });

    expect(updateRelation.mock.calls[0]?.[0]).not.toHaveProperty('reachJson');
    expect(result.relationHistory).toEqual([
      expect.objectContaining({
        relationId: 'rel-secret',
        op: 'update',
        reachJson: { all: false, holders: ['anna'] },
      }),
    ]);
  });

  it('skips rejected, skip-action, already-applied, and non-relation steps', async () => {
    const rejected = stubDeps({});
    const rejectedReview = reviewPacket({
      relationChanges: [
        relationChange({ id: 'rejected', decision: 'rejected' }),
        relationChange({ id: 'skip', action: 'skip' }),
        relationChange({ id: 'applied', appliedRelationId: 'rel-existing' }),
      ],
    });

    const rejectedResult = await applyStoryCompletionRelationChanges({
      deps: rejected,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: rejectedReview,
      step: 'all',
    });

    expect(rejected.createRelation).not.toHaveBeenCalled();
    expect(rejected.recordRevision).not.toHaveBeenCalled();
    expect(rejectedResult.indexedRelations).toEqual([]);
    expect(listIncompleteCompletionRelationItems(rejectedReview)).toEqual([]);

    const otherStep = stubDeps({});
    await applyStoryCompletionRelationChanges({
      deps: otherStep,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: reviewPacket({ relationChanges: [relationChange()] }),
      step: 'canon-facts',
    });

    expect(otherStep.createRelation).not.toHaveBeenCalled();
  });
});

function stubDeps(
  overrides: Partial<StoryCompletionRelationApplyDependencies>,
): StoryCompletionRelationApplyDependencies {
  return {
    listRelations: vi.fn().mockResolvedValue([]),
    createRelation: vi.fn().mockResolvedValue(relationRow({})),
    updateRelation: vi.fn().mockResolvedValue(relationRow({})),
    recordRevision: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function relationResult(
  overrides: Partial<StoryCompletionRelationChange['result']> = {},
): StoryCompletionRelationChange['result'] {
  return {
    sourceEntityId: 'anna',
    targetEntityId: 'ben',
    sourceLabel: 'Анна',
    targetLabel: 'Бен',
    relationType: 'союзник',
    reachJson: { all: true, holders: [] },
    note: '',
    ...overrides,
  };
}

function relationChange(
  overrides: Partial<StoryCompletionRelationChange> = {},
): StoryCompletionRelationChange {
  return {
    id: 'rel-change-1',
    relation: 'new',
    action: 'create',
    existingRelation: null,
    result: relationResult(),
    decision: 'approved',
    ...overrides,
  };
}

function reviewPacket(
  overrides: Partial<StoryCompletionReviewPacket> = {},
): StoryCompletionReviewPacket {
  return storyCompletionReviewPacketSchema.parse({
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId: 'project-1',
    sessionId: 'session-1',
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
    sceneSummary: { text: 'Итог сцены.', decision: 'approved' },
    ...overrides,
  });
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
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryRelationRow;
}
