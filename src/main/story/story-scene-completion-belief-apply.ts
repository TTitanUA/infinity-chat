import type { StorySubjectiveStateRow } from '@main/db/schema';
import type {
  ListStorySubjectiveStatesForHoldersInput,
  RecordStoryRevisionInput,
  UpsertStorySubjectiveStateInput,
} from '@main/db/repositories';
import { buildStorySubjectiveRevisionSlice } from '@main/db/repositories/story-entity-revisions';
import { normalizeStorySubjectiveIdentity } from '@shared/story-subjective-identity';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionBeliefChange,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  type StoryCompletionReviewStep,
} from '@shared/story-completion';

/**
 * Scene-completion apply path for durable L2 consolidation (Ф5.2): promotes a holder's lasting
 * belief/sentiment about a target into the project-scope subjective layer (review-gated, distinct
 * from per-turn 9b proposals) and logs a `subjective` revision so the scene can be reverted. The
 * prior durable row (if any) is read by identity to capture the before slice.
 */

export type StoryCompletionBeliefApplyDependencies = {
  readonly listStatesForHolders: (
    input: ListStorySubjectiveStatesForHoldersInput,
  ) => Promise<readonly StorySubjectiveStateRow[]>;
  readonly upsertState: (
    input: UpsertStorySubjectiveStateInput,
  ) => Promise<StorySubjectiveStateRow>;
  readonly recordRevision: (input: RecordStoryRevisionInput) => Promise<unknown>;
};

type BeliefRevisionContext = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sceneKey: string;
};

export async function applyStoryCompletionBeliefChanges(input: {
  readonly deps: StoryCompletionBeliefApplyDependencies;
  readonly projectId: string;
  readonly sceneKey: string;
  readonly review: StoryCompletionReviewPacket;
  readonly step: StoryCompletionReviewStep | 'all';
}): Promise<{
  readonly appliedStateIds: readonly string[];
  readonly review: StoryCompletionReviewPacket;
}> {
  const apply = input.step === 'all' || input.step === 'beliefs' || input.step === 'durable';

  if (!apply) {
    return { appliedStateIds: [], review: input.review };
  }

  const revision: BeliefRevisionContext = {
    projectId: input.projectId,
    sessionId: input.review.sessionId,
    sceneKey: input.sceneKey,
  };
  const appliedStateIds: string[] = [];
  const nextBeliefChanges: StoryCompletionBeliefChange[] = [];
  const holderRows = new Map<string, StorySubjectiveStateRow[]>();

  for (const change of input.review.beliefChanges) {
    if (!isApplicableBeliefCandidate(change)) {
      nextBeliefChanges.push(change);
      continue;
    }

    const holderId = change.result.holderEntityId;

    if (!holderRows.has(holderId)) {
      const rows = await input.deps.listStatesForHolders({
        projectId: input.projectId,
        sessionId: input.review.sessionId,
        holderEntityIds: [holderId],
      });
      holderRows.set(holderId, [...rows]);
    }

    const applied = await applyBeliefChange(input.deps, revision, change, holderRows);
    appliedStateIds.push(applied.id);
    nextBeliefChanges.push({ ...change, appliedStateId: applied.id });
  }

  const review = storyCompletionReviewPacketSchema.parse({
    ...input.review,
    beliefChanges: nextBeliefChanges,
  });

  return { appliedStateIds, review };
}

async function applyBeliefChange(
  deps: StoryCompletionBeliefApplyDependencies,
  revision: BeliefRevisionContext,
  change: StoryCompletionBeliefChange,
  holderRows: Map<string, StorySubjectiveStateRow[]>,
): Promise<StorySubjectiveStateRow> {
  const identity = normalizeStorySubjectiveIdentity({
    holderEntityId: change.result.holderEntityId,
    targetEntityId: change.result.targetEntityId,
    kind: change.result.kind,
    stateKey: change.result.stateKey,
  });
  const rows = holderRows.get(change.result.holderEntityId) ?? [];
  const before =
    rows.find(
      (row) =>
        row.kind === identity.kind &&
        row.target_entity_id === identity.targetEntityId &&
        row.state_key === identity.stateKey,
    ) ?? null;

  const updated = await deps.upsertState({
    projectId: revision.projectId,
    sessionId: revision.sessionId,
    holderEntityId: change.result.holderEntityId,
    targetEntityId: change.result.targetEntityId,
    kind: change.result.kind,
    stateKey: change.result.stateKey,
    value: {
      summary: change.result.summary,
      evidence: change.result.note.trim().length === 0 ? [] : [change.result.note.trim()],
      confidence: change.result.confidence,
      polarity: 0,
      band: null,
      details: {},
    },
    source: 'extractor',
  });

  await deps.recordRevision({
    projectId: revision.projectId,
    sourceSessionId: revision.sessionId,
    sourceSceneKey: revision.sceneKey,
    targetKind: 'subjective',
    targetId: updated.id,
    op: before === null ? 'create' : 'update',
    before: before === null ? null : buildStorySubjectiveRevisionSlice(before),
    after: buildStorySubjectiveRevisionSlice(updated),
  });

  // Refresh the working set so repeated identities in one scene chain correctly.
  const next = (holderRows.get(change.result.holderEntityId) ?? []).filter(
    (row) => row.id !== updated.id,
  );
  next.push(updated);
  holderRows.set(change.result.holderEntityId, next);

  return updated;
}

export function applyCompletionBeliefMergeUpdates(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const updates = new Map(input.beliefChanges.map((item) => [item.id, item]));

  assertKnownBeliefIds([...updates.keys()], new Set(review.beliefChanges.map((item) => item.id)));

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    beliefChanges: review.beliefChanges.map((item) => {
      const update = updates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.action === undefined ? {} : { action: update.action }),
        ...(update.result === undefined ? {} : { result: update.result }),
      };
    }),
  });
}

export function assertNoAppliedCompletionBeliefEdits(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): void {
  const byId = new Map(review.beliefChanges.map((item) => [item.id, item]));

  for (const update of input.beliefChanges) {
    const item = byId.get(update.id);

    if (
      item?.appliedStateId !== undefined &&
      (update.decision !== item.decision ||
        (update.action !== undefined && update.action !== item.action) ||
        (update.result !== undefined &&
          JSON.stringify(update.result) !== JSON.stringify(item.result)))
    ) {
      throw new RangeError('Applied completion belief change cannot be edited.');
    }
  }
}

export function listIncompleteCompletionBeliefItems(
  review: StoryCompletionReviewPacket,
): string[] {
  return review.beliefChanges
    .filter(isApplicableBeliefCandidate)
    .map((item) => `belief:${item.id}`);
}

function isApplicableBeliefCandidate(change: StoryCompletionBeliefChange): boolean {
  return (
    change.decision === 'approved' && change.action !== 'skip' && change.appliedStateId === undefined
  );
}

function assertKnownBeliefIds(ids: readonly string[], knownIds: ReadonlySet<string>): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion belief change: ${missingId}.`);
  }
}
