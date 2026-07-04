import { describe, expect, it, vi } from 'vitest';
import type { StoryEntityRow } from '@main/db/schema';
import {
  applyCompletionCodexMergeUpdates,
  applyStoryCompletionCodexEntities,
  assertNoAppliedCompletionCodexEdits,
  collectCompletionCodexAppliedEntityIds,
  listIncompleteCompletionCodexItems,
  type StoryCompletionCodexApplyDependencies,
} from '@main/story/story-scene-completion-codex-apply';
import {
  storyCompletionReviewApplyInputSchema,
  storyCompletionReviewPacketSchema,
  type StoryCompletionCanonFact,
  type StoryCompletionReviewPacket,
  type StoryCompletionStorylineUpdate,
} from '@shared/story-completion';

const timestamp = '2026-06-14T10:00:00.000Z';

describe('story scene completion codex apply', () => {
  it('creates a rule entity for an approved new canon fact', async () => {
    const created = storyEntityRow({ id: 'rule-new', kind_id: 'rule' });
    const deps = stubDeps({ createEntity: vi.fn().mockResolvedValue(created) });
    const review = reviewPacket({ canonFacts: [canonFact()] });

    const result = await applyStoryCompletionCodexEntities({
      deps,
      projectId: 'project-1',
      sceneKey: 'Kitchen',
      review,
      step: 'all',
    });

    expect(deps.createEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        kindId: 'rule',
        label: 'Цель обряда',
        attributes: expect.objectContaining({
          fact: 'Цель обряда — привязать Алину.',
          name: 'Цель обряда',
          profileStatus: 'confirmed',
          status: 'секрет',
          storyCanonProfileVersion: 1,
        }),
      }),
    );
    expect(result.review.canonFacts[0]?.appliedEntityId).toBe('rule-new');
    expect(result.indexedEntities).toEqual([created]);
    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        sourceSessionId: 'session-1',
        sourceSceneKey: 'Kitchen',
        targetKind: 'entity',
        targetId: 'rule-new',
        op: 'create',
        before: null,
        after: expect.objectContaining({ status: 'active' }),
      }),
    );
  });

  it('updates an existing rule entity and preserves unknown attribute keys', async () => {
    const existing = storyEntityRow({
      id: 'rule-1',
      kind_id: 'rule',
      attributes_json: { name: 'old', fact: 'old fact', custom: 'keep', profileStatus: 'candidate' },
    });
    const updateEntity = vi.fn().mockResolvedValue(storyEntityRow({ id: 'rule-1', kind_id: 'rule' }));
    const deps = stubDeps({ listEntities: vi.fn().mockResolvedValue([existing]), updateEntity });
    const review = reviewPacket({
      canonFacts: [
        canonFact({
          action: 'update',
          relation: 'refinement',
          existingEntity: {
            id: 'rule-1',
            refSlug: 'CN_RITUAL_1',
            label: 'Цель обряда',
            name: 'Цель обряда',
            fact: 'old fact',
          },
        }),
      ],
    });

    await applyStoryCompletionCodexEntities({
      deps,
      projectId: 'project-1',
      sceneKey: 'Kitchen',
      review,
      step: 'all',
    });

    expect(deps.createEntity).not.toHaveBeenCalled();
    expect(updateEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'rule-1',
        attributes: expect.objectContaining({
          custom: 'keep',
          fact: 'Цель обряда — привязать Алину.',
          name: 'Цель обряда',
          profileStatus: 'confirmed',
        }),
      }),
    );
    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        targetKind: 'entity',
        targetId: 'rule-1',
        op: 'update',
        before: expect.objectContaining({
          attributes_json: expect.objectContaining({ custom: 'keep', fact: 'old fact' }),
        }),
      }),
    );
  });

  it('skips rejected, skip-action, and already applied candidates', async () => {
    const deps = stubDeps({});
    const review = reviewPacket({
      canonFacts: [
        canonFact({ id: 'rejected', decision: 'rejected' }),
        canonFact({ id: 'skip', action: 'skip' }),
        canonFact({ id: 'applied', appliedEntityId: 'rule-existing' }),
      ],
    });

    const result = await applyStoryCompletionCodexEntities({
      deps,
      projectId: 'project-1',
      sceneKey: 'Kitchen',
      review,
      step: 'all',
    });

    expect(deps.createEntity).not.toHaveBeenCalled();
    expect(deps.updateEntity).not.toHaveBeenCalled();
    expect(result.indexedEntities).toEqual([]);
  });

  it('applies only the requested codex step', async () => {
    const deps = stubDeps({
      createEntity: vi
        .fn()
        .mockResolvedValueOnce(storyEntityRow({ id: 'quest-new', kind_id: 'quest' })),
    });
    const review = reviewPacket({
      canonFacts: [canonFact()],
      storylineUpdates: [storylineUpdate()],
    });

    await applyStoryCompletionCodexEntities({
      deps,
      projectId: 'project-1',
      sceneKey: 'Kitchen',
      review,
      step: 'storylines',
    });

    expect(deps.createEntity).toHaveBeenCalledTimes(1);
    expect(deps.createEntity).toHaveBeenCalledWith(expect.objectContaining({ kindId: 'quest' }));
  });

  it('merges apply-input decision/action/result into candidates', () => {
    const review = reviewPacket({ canonFacts: [canonFact({ id: 'fact-1' })] });
    const input = storyCompletionReviewApplyInputSchema.parse({
      projectId: 'project-1',
      sessionId: 'session-1',
      reviewId: review.id,
      canonFacts: [
        {
          id: 'fact-1',
          decision: 'rejected',
          action: 'skip',
        },
      ],
    });

    const merged = applyCompletionCodexMergeUpdates(review, input);

    expect(merged.canonFacts[0]).toMatchObject({ decision: 'rejected', action: 'skip' });
  });

  it('collects applied entity ids and lists incomplete codex items', () => {
    const review = reviewPacket({
      canonFacts: [canonFact({ id: 'pending' }), canonFact({ id: 'done', appliedEntityId: 'rule-x' })],
      storylineUpdates: [storylineUpdate({ id: 'line-pending' })],
    });

    expect(collectCompletionCodexAppliedEntityIds(review)).toEqual(['rule-x']);
    expect(listIncompleteCompletionCodexItems(review)).toEqual([
      'canon-fact:pending',
      'storyline:line-pending',
    ]);
  });

  it('rejects edits to an already applied codex candidate', () => {
    const review = reviewPacket({
      canonFacts: [canonFact({ id: 'fact-1', appliedEntityId: 'rule-1' })],
    });
    const input = storyCompletionReviewApplyInputSchema.parse({
      projectId: 'project-1',
      sessionId: 'session-1',
      reviewId: review.id,
      canonFacts: [{ id: 'fact-1', decision: 'rejected' }],
    });

    expect(() => assertNoAppliedCompletionCodexEdits(review, input)).toThrow(
      'Applied completion canon fact cannot be edited.',
    );
  });
});

function stubDeps(
  overrides: Partial<StoryCompletionCodexApplyDependencies>,
): StoryCompletionCodexApplyDependencies {
  return {
    listEntities: vi.fn().mockResolvedValue([]),
    createEntity: vi.fn().mockResolvedValue(storyEntityRow({})),
    updateEntity: vi.fn().mockResolvedValue(storyEntityRow({})),
    recordRevision: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function canonFact(overrides: Partial<StoryCompletionCanonFact> = {}): StoryCompletionCanonFact {
  return {
    id: 'fact-1',
    relation: 'new',
    action: 'create',
    existingEntity: null,
    result: {
      name: 'Цель обряда',
      label: 'Цель обряда',
      summary: 'Ритуал закрепляет Алину.',
      fact: 'Цель обряда — привязать Алину.',
      status: 'секрет',
      scope: 'семья',
      source: 'сцена',
      implications: '',
      contradictions: '',
    },
    decision: 'approved',
    ...overrides,
  };
}

function storylineUpdate(
  overrides: Partial<StoryCompletionStorylineUpdate> = {},
): StoryCompletionStorylineUpdate {
  return {
    id: 'line-1',
    relation: 'new',
    action: 'create',
    existingEntity: null,
    result: {
      name: 'Обряд деревни',
      label: 'Обряд деревни',
      summary: 'Линия про принятие в деревню.',
      dramatic_question: 'Примет ли Алина деревню?',
      engine: 'давление общины',
      stakes: 'свобода против принадлежности',
      entry_point: 'приезд в деревню',
      beats: 'приезд; обряд; выбор',
      resolution_options: 'остаться; уехать',
      related_entities: 'Алина; Артем',
      state: 'активна',
    },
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

function storyEntityRow(overrides: Partial<StoryEntityRow>): StoryEntityRow {
  return {
    id: 'entity-1',
    project_id: 'project-1',
    kind_id: 'rule',
    label: 'Сущность',
    ref_slug: 'CN_ENTITY_1',
    summary: '',
    // Легаси-поле БД (снос entity-visibility): StoryEntityRow ещё требует колонку (миграций нет),
    // но рантайм больше не читает это значение.
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: {},
    attribute_visibility_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryEntityRow;
}
