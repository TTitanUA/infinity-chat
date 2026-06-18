import type { StoryRelationRow } from '@main/db/schema';
import type {
  CreateStoryCodexRelationInput,
  RecordStoryRevisionInput,
  UpdateStoryCodexRelationInput,
} from '@main/db/repositories';
import { buildStoryRelationRevisionSlice } from '@main/db/repositories/story-entity-revisions';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionRelationChange,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  type StoryCompletionReviewStep,
} from '@shared/story-completion';

/**
 * Scene-completion apply path for extracted objective-layer relation changes (Ф5.2). Mirrors the
 * codex (rule/quest) apply: deterministic create/update against `story_relations`, each logged as a
 * revision (targetKind `relation`) so a scene's relation writes can be reverted. Kept separate from
 * the entity codex apply because relations are their own rows.
 */

const appliedRelationVisibility = 'assistant-visible';

export type StoryCompletionRelationApplyDependencies = {
  readonly listRelations: (input: {
    readonly projectId: string;
  }) => Promise<readonly StoryRelationRow[]>;
  readonly createRelation: (input: CreateStoryCodexRelationInput) => Promise<StoryRelationRow>;
  readonly updateRelation: (input: UpdateStoryCodexRelationInput) => Promise<StoryRelationRow>;
  readonly recordRevision: (input: RecordStoryRevisionInput) => Promise<unknown>;
};

type RelationRevisionContext = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sceneKey: string;
};

export async function applyStoryCompletionRelationChanges(input: {
  readonly deps: StoryCompletionRelationApplyDependencies;
  readonly projectId: string;
  readonly sceneKey: string;
  readonly review: StoryCompletionReviewPacket;
  readonly step: StoryCompletionReviewStep | 'all';
}): Promise<{
  readonly indexedRelations: readonly StoryRelationRow[];
  readonly review: StoryCompletionReviewPacket;
}> {
  const apply =
    input.step === 'all' || input.step === 'relations' || input.step === 'durable';

  if (!apply) {
    return { indexedRelations: [], review: input.review };
  }

  const revision: RelationRevisionContext = {
    projectId: input.projectId,
    sessionId: input.review.sessionId,
    sceneKey: input.sceneKey,
  };
  const indexedRelations: StoryRelationRow[] = [];
  const nextRelationChanges: StoryCompletionRelationChange[] = [];
  let existing: readonly StoryRelationRow[] | null = null;

  for (const change of input.review.relationChanges) {
    if (!isApplicableRelationCandidate(change)) {
      nextRelationChanges.push(change);
      continue;
    }

    existing ??= await input.deps.listRelations({ projectId: input.projectId });
    const relation = await applyRelationChange(input.deps, revision, change, existing);
    indexedRelations.push(relation);
    nextRelationChanges.push({ ...change, appliedRelationId: relation.id });
  }

  const review = storyCompletionReviewPacketSchema.parse({
    ...input.review,
    relationChanges: nextRelationChanges,
  });

  return { indexedRelations, review };
}

async function applyRelationChange(
  deps: StoryCompletionRelationApplyDependencies,
  revision: RelationRevisionContext,
  change: StoryCompletionRelationChange,
  existing: readonly StoryRelationRow[],
): Promise<StoryRelationRow> {
  const target = resolveRelationTarget(change, existing);

  if (target !== null) {
    const updated = await deps.updateRelation({
      projectId: revision.projectId,
      id: target.id,
      relationType: change.result.relationType,
      strength: change.result.strength,
      visibility: change.result.visibility,
      attributes: buildRelationAttributes(change),
    });

    await recordRelationRevision(deps, revision, 'update', target, updated);

    return updated;
  }

  const created = await deps.createRelation({
    projectId: revision.projectId,
    sourceEntityId: change.result.sourceEntityId,
    targetEntityId: change.result.targetEntityId,
    relationType: change.result.relationType,
    strength: change.result.strength,
    visibility: change.result.visibility ?? appliedRelationVisibility,
    attributes: buildRelationAttributes(change),
  });

  await recordRelationRevision(deps, revision, 'create', null, created);

  return created;
}

function buildRelationAttributes(change: StoryCompletionRelationChange): Record<string, unknown> {
  return {
    // The relation has no separate prose field — `note` IS its objective summary, so store it under
    // `summary`, the only relation text the runtime injects into the NPC context.
    summary: change.result.note,
    sourceLabel: change.result.sourceLabel,
    targetLabel: change.result.targetLabel,
  };
}

function resolveRelationTarget(
  change: StoryCompletionRelationChange,
  existing: readonly StoryRelationRow[],
): StoryRelationRow | null {
  if (change.action !== 'update' || change.existingRelation === null) {
    return null;
  }

  return existing.find((relation) => relation.id === change.existingRelation!.id) ?? null;
}

async function recordRelationRevision(
  deps: StoryCompletionRelationApplyDependencies,
  revision: RelationRevisionContext,
  op: 'create' | 'update',
  before: StoryRelationRow | null,
  after: StoryRelationRow,
): Promise<void> {
  await deps.recordRevision({
    projectId: revision.projectId,
    sourceSessionId: revision.sessionId,
    sourceSceneKey: revision.sceneKey,
    targetKind: 'relation',
    targetId: after.id,
    op,
    before: before === null ? null : buildStoryRelationRevisionSlice(before),
    after: buildStoryRelationRevisionSlice(after),
  });
}

export function applyCompletionRelationMergeUpdates(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const updates = new Map(input.relationChanges.map((item) => [item.id, item]));

  assertKnownRelationIds(
    [...updates.keys()],
    new Set(review.relationChanges.map((item) => item.id)),
  );

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    relationChanges: review.relationChanges.map((item) => {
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

export function assertNoAppliedCompletionRelationEdits(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): void {
  const byId = new Map(review.relationChanges.map((item) => [item.id, item]));

  for (const update of input.relationChanges) {
    const item = byId.get(update.id);

    if (
      item?.appliedRelationId !== undefined &&
      (update.decision !== item.decision ||
        (update.action !== undefined && update.action !== item.action) ||
        (update.result !== undefined &&
          JSON.stringify(update.result) !== JSON.stringify(item.result)))
    ) {
      throw new RangeError('Applied completion relation change cannot be edited.');
    }
  }
}

export function collectCompletionRelationAppliedIds(
  review: StoryCompletionReviewPacket,
): string[] {
  return [
    ...new Set(
      review.relationChanges
        .map((item) => item.appliedRelationId)
        .filter((id): id is string => id !== undefined),
    ),
  ];
}

export function listIncompleteCompletionRelationItems(
  review: StoryCompletionReviewPacket,
): string[] {
  return review.relationChanges
    .filter(isApplicableRelationCandidate)
    .map((item) => `relation:${item.id}`);
}

function isApplicableRelationCandidate(change: StoryCompletionRelationChange): boolean {
  return (
    change.decision === 'approved' &&
    change.action !== 'skip' &&
    change.appliedRelationId === undefined
  );
}

function assertKnownRelationIds(ids: readonly string[], knownIds: ReadonlySet<string>): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion relation change: ${missingId}.`);
  }
}
