import { describe, expect, it, vi } from 'vitest';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import {
  applyStoryCompletionBeliefChanges,
  type StoryCompletionBeliefApplyDependencies,
} from '@main/story/story-scene-completion-belief-apply';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionBeliefChange,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';

const timestamp = '2026-06-18T10:00:00.000Z';

describe('story scene completion belief apply', () => {
  it('upserts a new durable belief and logs a create revision', async () => {
    const upserted = stateRow({ id: 'state-new' });
    const deps = stubDeps({ upsertState: vi.fn().mockResolvedValue(upserted) });
    const review = reviewPacket({ beliefChanges: [beliefChange()] });

    const result = await applyStoryCompletionBeliefChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review,
      step: 'all',
    });

    expect(deps.upsertState).toHaveBeenCalledWith(
      expect.objectContaining({
        holderEntityId: 'anna',
        targetEntityId: 'ben',
        kind: 'sentiment',
        stateKey: 'доверие',
        source: 'extractor',
      }),
    );
    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        targetKind: 'subjective',
        targetId: 'state-new',
        op: 'create',
        before: null,
      }),
    );
    expect(result.review.beliefChanges[0]?.appliedStateId).toBe('state-new');
    expect(result.appliedStateIds).toEqual(['state-new']);
  });

  it('logs an update revision when a matching durable state already exists', async () => {
    const existing = stateRow({
      id: 'state-1',
      kind: 'sentiment',
      target_entity_id: 'ben',
      state_key: 'доверие',
    });
    const deps = stubDeps({
      listStatesForHolders: vi.fn().mockResolvedValue([existing]),
      upsertState: vi.fn().mockResolvedValue(stateRow({ id: 'state-1' })),
    });

    await applyStoryCompletionBeliefChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: reviewPacket({ beliefChanges: [beliefChange()] }),
      step: 'beliefs',
    });

    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        targetKind: 'subjective',
        targetId: 'state-1',
        op: 'update',
        before: expect.objectContaining({ confidence: expect.any(Number) }),
      }),
    );
  });

  it('skips when the step is not beliefs or all', async () => {
    const deps = stubDeps({});

    await applyStoryCompletionBeliefChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: reviewPacket({ beliefChanges: [beliefChange()] }),
      step: 'attributes',
    });

    expect(deps.upsertState).not.toHaveBeenCalled();
  });
});

function stubDeps(
  overrides: Partial<StoryCompletionBeliefApplyDependencies>,
): StoryCompletionBeliefApplyDependencies {
  return {
    listStatesForHolders: vi.fn().mockResolvedValue([]),
    upsertState: vi.fn().mockResolvedValue(stateRow({})),
    recordRevision: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function beliefChange(
  overrides: Partial<StoryCompletionBeliefChange> = {},
): StoryCompletionBeliefChange {
  return {
    id: 'belief-1',
    action: 'create',
    result: {
      holderEntityId: 'anna',
      holderLabel: 'Анна',
      targetEntityId: 'ben',
      targetLabel: 'Бен',
      kind: 'sentiment',
      stateKey: 'доверие',
      summary: 'Анна доверяет Бену.',
      confidence: 0.8,
      note: 'После совместного боя.',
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

function stateRow(overrides: Partial<StorySubjectiveStateRow>): StorySubjectiveStateRow {
  return {
    id: 'state-x',
    project_id: 'project-1',
    session_id: 'session-1',
    scope: 'project',
    holder_entity_id: 'anna',
    target_entity_id: 'ben',
    target_entity_identity: 'ben',
    kind: 'sentiment',
    state_key: 'доверие',
    value_json: { summary: 'Анна доверяет Бену.', evidence: [], confidence: 0.8 },
    confidence: 0.8,
    evidence_json: [],
    source_message_id: null,
    source: 'extractor',
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StorySubjectiveStateRow;
}
