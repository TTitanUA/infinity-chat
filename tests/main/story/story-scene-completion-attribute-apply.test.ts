import { describe, expect, it, vi } from 'vitest';
import type { StoryEntityRow } from '@main/db/schema';
import {
  applyStoryCompletionAttributeChanges,
  collectCompletionAttributeAppliedEntityIds,
  type StoryCompletionAttributeApplyDependencies,
} from '@main/story/story-scene-completion-attribute-apply';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionAttributeChange,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';

const timestamp = '2026-06-18T10:00:00.000Z';

describe('story scene completion attribute apply', () => {
  it('merges an attribute + visibility into the entity and logs an update revision', async () => {
    const anna = entityRow({ id: 'anna', attributes_json: { mood: 'спокойная' } });
    const deps = stubDeps({
      listEntities: vi.fn().mockResolvedValue([anna]),
      updateEntity: vi.fn(async (input) =>
        entityRow({
          id: 'anna',
          attributes_json: input.attributes as Record<string, unknown>,
          attribute_visibility_json: input.attributeVisibility as Record<string, unknown>,
        }),
      ),
    });
    const review = reviewPacket({ attributeChanges: [attributeChange()] });

    const result = await applyStoryCompletionAttributeChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review,
      step: 'all',
    });

    expect(deps.updateEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'anna',
        attributes: { mood: 'встревоженная' },
        attributeVisibility: { mood: 'public' },
      }),
    );
    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        targetKind: 'entity',
        targetId: 'anna',
        op: 'update',
        before: expect.objectContaining({ attributes_json: { mood: 'спокойная' } }),
      }),
    );
    expect(result.review.attributeChanges[0]?.appliedEntityId).toBe('anna');
    expect(collectCompletionAttributeAppliedEntityIds(result.review)).toEqual(['anna']);
    // Снимок для истории атрибута (Fix 10-real Шаг 2): ключ уже был в attributes_json → op=update.
    expect(result.attributeHistory).toEqual([
      expect.objectContaining({
        entityId: 'anna',
        attributeKey: 'mood',
        sourceSessionId: 'session-1',
        sourceSceneKey: 'Деревня',
        op: 'update',
        value: 'встревоженная',
        visibility: 'public',
        note: null,
      }),
    ]);
  });

  it('chains multiple changes to the same entity onto the prior result', async () => {
    const anna = entityRow({ id: 'anna', attributes_json: { mood: 'спокойная' } });
    const updateEntity = vi.fn(async (input) =>
      entityRow({
        id: 'anna',
        attributes_json: input.attributes as Record<string, unknown>,
        attribute_visibility_json: input.attributeVisibility as Record<string, unknown>,
      }),
    );
    const deps = stubDeps({ listEntities: vi.fn().mockResolvedValue([anna]), updateEntity });
    const review = reviewPacket({
      attributeChanges: [
        attributeChange({ id: 'c1', result: attributeResult({ attributeKey: 'mood', value: 'злая' }) }),
        attributeChange({
          id: 'c2',
          result: attributeResult({ attributeKey: 'secret', value: 'шпион', visibility: 'private' }),
        }),
      ],
    });

    const result = await applyStoryCompletionAttributeChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review,
      step: 'all',
    });

    expect(updateEntity).toHaveBeenCalledTimes(2);
    // The second update accumulates onto the first change's merged attributes.
    expect(updateEntity).toHaveBeenLastCalledWith(
      expect.objectContaining({
        attributes: { mood: 'злая', secret: 'шпион' },
        attributeVisibility: { mood: 'public', secret: 'private' },
      }),
    );
    // История атрибутов (Fix 10-real Шаг 2): 'mood' уже существовал → update, 'secret' — новый ключ →
    // create (op считается ДО мёржа, по снимку на момент правки, не по итоговому накопленному состоянию).
    expect(result.attributeHistory).toEqual([
      expect.objectContaining({ entityId: 'anna', attributeKey: 'mood', op: 'update', value: 'злая' }),
      expect.objectContaining({
        entityId: 'anna',
        attributeKey: 'secret',
        op: 'create',
        value: 'шпион',
        visibility: 'private',
      }),
    ]);
  });

  it('skips when the step is not attributes or all', async () => {
    const deps = stubDeps({});

    const result = await applyStoryCompletionAttributeChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: reviewPacket({ attributeChanges: [attributeChange()] }),
      step: 'relations',
    });

    expect(deps.updateEntity).not.toHaveBeenCalled();
    expect(result.attributeHistory).toEqual([]);
  });
});

function stubDeps(
  overrides: Partial<StoryCompletionAttributeApplyDependencies>,
): StoryCompletionAttributeApplyDependencies {
  return {
    listEntities: vi.fn().mockResolvedValue([]),
    updateEntity: vi.fn().mockResolvedValue(entityRow({})),
    recordRevision: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function attributeResult(
  overrides: Partial<StoryCompletionAttributeChange['result']> = {},
): StoryCompletionAttributeChange['result'] {
  return {
    entityId: 'anna',
    entityLabel: 'Анна',
    attributeKey: 'mood',
    value: 'встревоженная',
    visibility: 'public',
    note: '',
    ...overrides,
  };
}

function attributeChange(
  overrides: Partial<StoryCompletionAttributeChange> = {},
): StoryCompletionAttributeChange {
  return {
    id: 'attr-1',
    action: 'update',
    existingAttributeValue: 'спокойная',
    result: attributeResult(),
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

function entityRow(overrides: Partial<StoryEntityRow>): StoryEntityRow {
  return {
    id: 'anna',
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'CH_ANNA',
    summary: '',
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: {},
    attribute_visibility_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryEntityRow;
}
