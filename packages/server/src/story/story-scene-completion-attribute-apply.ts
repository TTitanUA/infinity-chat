import { decodeJson } from '@main/db/json';
import type { JsonValue, StoryEntityRow } from '@main/db/schema';
import type {
  RecordStoryRevisionInput,
  StoryCompletionAttributeHistoryInput,
  UpdateStoryCodexEntityInput,
} from '@main/db/repositories';
import { buildStoryEntityRevisionSlice } from '@main/db/repositories/story-entity-revisions';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionAttributeChange,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  type StoryCompletionReviewStep,
} from '@shared/story-completion';

/**
 * Scene-completion apply path for extracted durable character-attribute changes (Ф5.2). Each change
 * merges one key into an existing entity's `attributes_json` (+ per-attribute visibility) and is
 * logged as an entity revision so the scene can be reverted. Multiple changes to the same entity in
 * one scene chain correctly: the working row map is refreshed after each update so each revision's
 * before/after reflects the prior change.
 */

export type StoryCompletionAttributeApplyDependencies = {
  readonly listEntities: (input: {
    readonly projectId: string;
  }) => Promise<readonly StoryEntityRow[]>;
  readonly updateEntity: (input: UpdateStoryCodexEntityInput) => Promise<StoryEntityRow>;
  readonly recordRevision: (input: RecordStoryRevisionInput) => Promise<unknown>;
};

type AttributeRevisionContext = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sceneKey: string;
};

export async function applyStoryCompletionAttributeChanges(input: {
  readonly deps: StoryCompletionAttributeApplyDependencies;
  readonly projectId: string;
  readonly sceneKey: string;
  readonly review: StoryCompletionReviewPacket;
  readonly step: StoryCompletionReviewStep | 'all';
}): Promise<{
  readonly indexedEntities: readonly StoryEntityRow[];
  // Снимки изменённых атрибутов для истории (Fix 10-real Шаг 2) — ординал хребта добавит транзакция
  // завершения.
  readonly attributeHistory: readonly StoryCompletionAttributeHistoryInput[];
  readonly review: StoryCompletionReviewPacket;
}> {
  const apply =
    input.step === 'all' || input.step === 'attributes' || input.step === 'durable';

  if (!apply) {
    return { indexedEntities: [], attributeHistory: [], review: input.review };
  }

  const revision: AttributeRevisionContext = {
    projectId: input.projectId,
    sessionId: input.review.sessionId,
    sceneKey: input.sceneKey,
  };
  const indexedEntities: StoryEntityRow[] = [];
  const attributeHistory: StoryCompletionAttributeHistoryInput[] = [];
  const nextAttributeChanges: StoryCompletionAttributeChange[] = [];
  let workingRows: Map<string, StoryEntityRow> | null = null;

  for (const change of input.review.attributeChanges) {
    if (!isApplicableAttributeCandidate(change)) {
      nextAttributeChanges.push(change);
      continue;
    }

    if (workingRows === null) {
      const rows = await input.deps.listEntities({ projectId: input.projectId });
      workingRows = new Map(rows.map((row) => [row.id, row]));
    }

    const target = workingRows.get(change.result.entityId) ?? null;

    if (target === null) {
      // The entity no longer exists — leave the candidate unapplied rather than fail the batch.
      nextAttributeChanges.push(change);
      continue;
    }

    const { updated, op } = await applyAttributeChange(input.deps, revision, change, target);
    workingRows.set(updated.id, updated);
    indexedEntities.push(updated);
    attributeHistory.push(buildAttributeHistoryEntry(revision, change, updated, op));
    nextAttributeChanges.push({ ...change, appliedEntityId: updated.id });
  }

  const review = storyCompletionReviewPacketSchema.parse({
    ...input.review,
    attributeChanges: nextAttributeChanges,
  });

  return { indexedEntities, attributeHistory, review };
}

async function applyAttributeChange(
  deps: StoryCompletionAttributeApplyDependencies,
  revision: AttributeRevisionContext,
  change: StoryCompletionAttributeChange,
  target: StoryEntityRow,
): Promise<{ readonly updated: StoryEntityRow; readonly op: 'create' | 'update' }> {
  const currentAttributes = asRecord(decodeJson<JsonValue>(target.attributes_json));
  // op ДО мёржа: ключ уже был в attributes_json → update, иначе это первое значение → create.
  const op: 'create' | 'update' = Object.prototype.hasOwnProperty.call(
    currentAttributes,
    change.result.attributeKey,
  )
    ? 'update'
    : 'create';
  const attributes = {
    ...currentAttributes,
    [change.result.attributeKey]: change.result.value,
  };
  const attributeVisibility = {
    ...asRecord(decodeJson<JsonValue>(target.attribute_visibility_json)),
    [change.result.attributeKey]: change.result.visibility,
  };
  const updated = await deps.updateEntity({
    projectId: revision.projectId,
    id: target.id,
    attributes,
    attributeVisibility,
  });

  await deps.recordRevision({
    projectId: revision.projectId,
    sourceSessionId: revision.sessionId,
    sourceSceneKey: revision.sceneKey,
    targetKind: 'entity',
    targetId: updated.id,
    op: 'update',
    before: buildStoryEntityRevisionSlice(target),
    after: buildStoryEntityRevisionSlice(updated),
  });

  return { updated, op };
}

// Снимок значения атрибута на момент правки сценой (Fix 10-real Шаг 2). Берём ровно то, что только
// что записали в story_entities (value/visibility/note из change.result), чтобы не зависеть от
// формата вернувшегося json.
function buildAttributeHistoryEntry(
  revision: AttributeRevisionContext,
  change: StoryCompletionAttributeChange,
  updated: StoryEntityRow,
  op: 'create' | 'update',
): StoryCompletionAttributeHistoryInput {
  const note = change.result.note.trim();

  return {
    entityId: updated.id,
    attributeKey: change.result.attributeKey,
    sourceSessionId: revision.sessionId,
    sourceSceneKey: revision.sceneKey,
    op,
    value: change.result.value,
    visibility: change.result.visibility,
    note: note.length > 0 ? note : null,
  };
}

export function applyCompletionAttributeMergeUpdates(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const updates = new Map(input.attributeChanges.map((item) => [item.id, item]));

  assertKnownAttributeIds(
    [...updates.keys()],
    new Set(review.attributeChanges.map((item) => item.id)),
  );

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    attributeChanges: review.attributeChanges.map((item) => {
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

export function assertNoAppliedCompletionAttributeEdits(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): void {
  const byId = new Map(review.attributeChanges.map((item) => [item.id, item]));

  for (const update of input.attributeChanges) {
    const item = byId.get(update.id);

    if (
      item?.appliedEntityId !== undefined &&
      (update.decision !== item.decision ||
        (update.action !== undefined && update.action !== item.action) ||
        (update.result !== undefined &&
          JSON.stringify(update.result) !== JSON.stringify(item.result)))
    ) {
      throw new RangeError('Applied completion attribute change cannot be edited.');
    }
  }
}

export function collectCompletionAttributeAppliedEntityIds(
  review: StoryCompletionReviewPacket,
): string[] {
  return [
    ...new Set(
      review.attributeChanges
        .map((item) => item.appliedEntityId)
        .filter((id): id is string => id !== undefined),
    ),
  ];
}

export function listIncompleteCompletionAttributeItems(
  review: StoryCompletionReviewPacket,
): string[] {
  return review.attributeChanges
    .filter(isApplicableAttributeCandidate)
    .map((item) => `attribute:${item.id}`);
}

function isApplicableAttributeCandidate(change: StoryCompletionAttributeChange): boolean {
  return (
    change.decision === 'approved' &&
    change.action !== 'skip' &&
    change.appliedEntityId === undefined
  );
}

function asRecord(value: JsonValue): Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

function assertKnownAttributeIds(ids: readonly string[], knownIds: ReadonlySet<string>): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion attribute change: ${missingId}.`);
  }
}
