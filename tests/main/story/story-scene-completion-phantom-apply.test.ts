import { describe, expect, it, vi } from 'vitest';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import {
  applyStoryCompletionPhantomChanges,
  storyPhantomPropositionStateKey,
  storyPhantomStateKey,
  type StoryCompletionPhantomApplyDependencies,
} from '@main/story/story-scene-completion-phantom-apply';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionPhantomChange,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';

const timestamp = '2026-06-18T10:00:00.000Z';

describe('story scene completion phantom apply', () => {
  it('upserts a phantom pinned to the attribute and logs a create revision', async () => {
    const upserted = stateRow({ id: 'state-new' });
    const deps = stubDeps({ upsertState: vi.fn().mockResolvedValue(upserted) });
    const review = reviewPacket({ phantomChanges: [phantomChange()] });

    const result = await applyStoryCompletionPhantomChanges({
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
        kind: 'phantom',
        stateKey: storyPhantomStateKey('возраст'),
        source: 'extractor',
        value: expect.objectContaining({ aboutAttribute: 'возраст' }),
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
    expect(result.review.phantomChanges[0]?.appliedStateId).toBe('state-new');
    expect(result.appliedStateIds).toEqual(['state-new']);
  });

  it('logs an update revision when a matching phantom already exists', async () => {
    const existing = stateRow({
      id: 'state-1',
      kind: 'phantom',
      target_entity_id: 'ben',
      state_key: storyPhantomStateKey('возраст'),
    });
    const deps = stubDeps({
      listStatesForHolders: vi.fn().mockResolvedValue([existing]),
      upsertState: vi.fn().mockResolvedValue(stateRow({ id: 'state-1' })),
    });

    await applyStoryCompletionPhantomChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: reviewPacket({ phantomChanges: [phantomChange()] }),
      step: 'durable',
    });

    expect(deps.recordRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        targetKind: 'subjective',
        targetId: 'state-1',
        op: 'update',
      }),
    );
  });

  it('skips when the step is neither durable nor all', async () => {
    const deps = stubDeps({});

    await applyStoryCompletionPhantomChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Деревня',
      review: reviewPacket({ phantomChanges: [phantomChange()] }),
      step: 'beliefs',
    });

    expect(deps.upsertState).not.toHaveBeenCalled();
  });

  it('applies a proposition phantom with null target and null aboutAttribute, keyed by summary slug', async () => {
    const upserted = stateRow({
      id: 'state-proposition-1',
      target_entity_id: null,
      kind: 'phantom',
      state_key: storyPhantomPropositionStateKey('Тимур верит, что причина крушения — бракованная линза.'),
      value_json: {
        summary: 'Тимур верит, что причина крушения — бракованная линза.',
        evidence: [],
        confidence: 0.6,
        aboutAttribute: null,
      },
    });
    const deps = stubDeps({ upsertState: vi.fn().mockResolvedValue(upserted) });
    const review = reviewPacket({ phantomChanges: [propositionPhantomChange()] });

    const result = await applyStoryCompletionPhantomChanges({
      deps,
      projectId: 'project-1',
      sceneKey: 'Крушение',
      review,
      step: 'all',
    });

    const expectedStateKey = storyPhantomPropositionStateKey(
      'Тимур верит, что причина крушения — бракованная линза.',
    );

    expect(expectedStateKey).toBe('phantom:proposition:тимур-верит-что-причина-крушения-бракованная-линза');
    expect(deps.upsertState).toHaveBeenCalledWith(
      expect.objectContaining({
        holderEntityId: 'timur',
        targetEntityId: null,
        kind: 'phantom',
        stateKey: expectedStateKey,
        value: expect.objectContaining({ aboutAttribute: null }),
      }),
    );
    expect(result.appliedStateIds).toEqual(['state-proposition-1']);
    expect(result.review.phantomChanges[0]?.appliedStateId).toBe('state-proposition-1');
  });
});

function stubDeps(
  overrides: Partial<StoryCompletionPhantomApplyDependencies>,
): StoryCompletionPhantomApplyDependencies {
  return {
    listStatesForHolders: vi.fn().mockResolvedValue([]),
    upsertState: vi.fn().mockResolvedValue(stateRow({})),
    recordRevision: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function phantomChange(
  overrides: Partial<StoryCompletionPhantomChange> = {},
): StoryCompletionPhantomChange {
  return {
    id: 'phantom-1',
    action: 'create',
    result: {
      holderEntityId: 'anna',
      holderLabel: 'Анна',
      targetEntityId: 'ben',
      targetLabel: 'Бен',
      attributeKey: 'возраст',
      attributeLabel: '',
      summary: 'Анна думает, что Бену под пятьдесят.',
      confidence: 0.7,
      note: 'Он обмолвился о войне тридцатилетней давности.',
      truthValue: '40',
    },
    decision: 'approved',
    ...overrides,
  };
}

function propositionPhantomChange(
  overrides: Partial<StoryCompletionPhantomChange> = {},
): StoryCompletionPhantomChange {
  return {
    id: 'phantom-proposition-1',
    action: 'create',
    result: {
      holderEntityId: 'timur',
      holderLabel: 'Тимур',
      subjectKind: 'proposition',
      targetEntityId: null,
      targetLabel: '',
      attributeKey: '',
      attributeLabel: '',
      summary: 'Тимур верит, что причина крушения — бракованная линза.',
      confidence: 0.6,
      note: 'Осмотрел обломки.',
      truthValue: '',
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
    kind: 'phantom',
    state_key: storyPhantomStateKey('возраст'),
    value_json: {
      summary: 'Анна думает, что Бену под пятьдесят.',
      evidence: [],
      confidence: 0.7,
      aboutAttribute: 'возраст',
    },
    confidence: 0.7,
    evidence_json: [],
    source_message_id: null,
    source: 'extractor',
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StorySubjectiveStateRow;
}
