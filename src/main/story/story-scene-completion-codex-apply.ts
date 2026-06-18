import { decodeJson } from '@main/db/json';
import type { StoryEntityRow } from '@main/db/schema';
import type {
  CreateStoryCodexEntityInput,
  RecordStoryRevisionInput,
  UpdateStoryCodexEntityInput,
} from '@main/db/repositories';
import { buildStoryEntityRevisionSlice } from '@main/db/repositories/story-entity-revisions';
import type { JsonValue } from '@shared/ipc';
import {
  buildStoryEntityAttributes,
  storyCanonAttributeBuildConfig,
  storyStorylineAttributeBuildConfig,
} from '@shared/story-codex-attributes';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionCanonFact,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  type StoryCompletionReviewStep,
  type StoryCompletionStorylineUpdate,
} from '@shared/story-completion';

/**
 * Scene completion apply path for extracted canon facts (`rule` entities) and storyline updates
 * (`quest` entities). Kept out of `story-scenes-service.ts` to honor file-size rules; the service
 * binds `window`-free `storyCodex` repository functions as dependencies.
 */

const appliedCodexProfileStatus = 'confirmed';
const appliedCodexVisibility = 'assistant-visible';

export type StoryCompletionCodexApplyDependencies = {
  readonly listEntities: (input: {
    readonly projectId: string;
    readonly kindId: 'quest' | 'rule';
  }) => Promise<readonly StoryEntityRow[]>;
  readonly createEntity: (input: CreateStoryCodexEntityInput) => Promise<StoryEntityRow>;
  readonly updateEntity: (input: UpdateStoryCodexEntityInput) => Promise<StoryEntityRow>;
  // Ф5: every durable create/update is logged as a revision so a scene can be reverted.
  readonly recordRevision: (input: RecordStoryRevisionInput) => Promise<unknown>;
};

// Provenance for the revision log: who (session) and which scene applied the durable change.
type StoryCompletionRevisionContext = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sceneKey: string;
};

type CompletionCodexCandidate = {
  readonly action: StoryCompletionCanonFact['action'];
  readonly appliedEntityId?: string | undefined;
  readonly decision: StoryCompletionCanonFact['decision'];
};

export async function applyStoryCompletionCodexEntities(input: {
  readonly deps: StoryCompletionCodexApplyDependencies;
  readonly projectId: string;
  readonly sceneKey: string;
  readonly review: StoryCompletionReviewPacket;
  readonly step: StoryCompletionReviewStep | 'all';
}): Promise<{
  readonly indexedEntities: readonly StoryEntityRow[];
  readonly review: StoryCompletionReviewPacket;
}> {
  const indexedEntities: StoryEntityRow[] = [];
  const applyCanon = input.step === 'all' || input.step === 'canon-facts';
  const applyStorylines = input.step === 'all' || input.step === 'storylines';
  const revision: StoryCompletionRevisionContext = {
    projectId: input.projectId,
    sessionId: input.review.sessionId,
    sceneKey: input.sceneKey,
  };
  let canonExisting: readonly StoryEntityRow[] | null = null;
  let storylineExisting: readonly StoryEntityRow[] | null = null;

  const nextCanonFacts: StoryCompletionCanonFact[] = [];

  for (const fact of input.review.canonFacts) {
    if (!applyCanon || !isApplicableCompletionCodexCandidate(fact)) {
      nextCanonFacts.push(fact);
      continue;
    }

    canonExisting ??= await input.deps.listEntities({ projectId: input.projectId, kindId: 'rule' });
    const entity = await applyCanonFactEntity(input.deps, revision, fact, canonExisting);
    indexedEntities.push(entity);
    nextCanonFacts.push({ ...fact, appliedEntityId: entity.id });
  }

  const nextStorylineUpdates: StoryCompletionStorylineUpdate[] = [];

  for (const storyline of input.review.storylineUpdates) {
    if (!applyStorylines || !isApplicableCompletionCodexCandidate(storyline)) {
      nextStorylineUpdates.push(storyline);
      continue;
    }

    storylineExisting ??= await input.deps.listEntities({
      projectId: input.projectId,
      kindId: 'quest',
    });
    const entity = await applyStorylineEntity(input.deps, revision, storyline, storylineExisting);
    indexedEntities.push(entity);
    nextStorylineUpdates.push({ ...storyline, appliedEntityId: entity.id });
  }

  const review = storyCompletionReviewPacketSchema.parse({
    ...input.review,
    canonFacts: nextCanonFacts,
    storylineUpdates: nextStorylineUpdates,
  });

  return { indexedEntities, review };
}

async function applyCanonFactEntity(
  deps: StoryCompletionCodexApplyDependencies,
  revision: StoryCompletionRevisionContext,
  fact: StoryCompletionCanonFact,
  existing: readonly StoryEntityRow[],
): Promise<StoryEntityRow> {
  const label = fact.result.label.trim() || fact.result.name.trim();
  const summary = fact.result.summary.trim();
  const target = resolveUpdateTarget(fact, existing);
  const draft = {
    contradictions: fact.result.contradictions,
    fact: fact.result.fact,
    implications: fact.result.implications,
    scope: fact.result.scope,
    source: fact.result.source,
    status: fact.result.status,
  };

  if (target !== null) {
    const attributes = buildStoryEntityAttributes({
      draft,
      existingAttributes: decodeJson<JsonValue>(target.attributes_json),
      name: fact.result.name,
      profileStatus: appliedCodexProfileStatus,
      sourceNodeId: target.id,
      config: storyCanonAttributeBuildConfig,
    });
    const updated = await deps.updateEntity({
      projectId: revision.projectId,
      id: target.id,
      label,
      summary,
      attributes,
    });

    await recordEntityRevision(deps, revision, 'update', target, updated);

    return updated;
  }

  const attributes = buildStoryEntityAttributes({
    draft,
    existingAttributes: undefined,
    name: fact.result.name,
    profileStatus: appliedCodexProfileStatus,
    sourceNodeId: '',
    config: storyCanonAttributeBuildConfig,
  });
  const created = await deps.createEntity({
    projectId: revision.projectId,
    kindId: 'rule',
    label,
    summary,
    visibility: appliedCodexVisibility,
    attributes,
  });

  await recordEntityRevision(deps, revision, 'create', null, created);

  return created;
}

async function applyStorylineEntity(
  deps: StoryCompletionCodexApplyDependencies,
  revision: StoryCompletionRevisionContext,
  storyline: StoryCompletionStorylineUpdate,
  existing: readonly StoryEntityRow[],
): Promise<StoryEntityRow> {
  const label = storyline.result.label.trim() || storyline.result.name.trim();
  const summary = storyline.result.summary.trim();
  const target = resolveUpdateTarget(storyline, existing);
  const draft = {
    beats: storyline.result.beats,
    dramatic_question: storyline.result.dramatic_question,
    engine: storyline.result.engine,
    entry_point: storyline.result.entry_point,
    related_entities: storyline.result.related_entities,
    resolution_options: storyline.result.resolution_options,
    stakes: storyline.result.stakes,
    state: storyline.result.state,
  };

  if (target !== null) {
    const attributes = buildStoryEntityAttributes({
      draft,
      existingAttributes: decodeJson<JsonValue>(target.attributes_json),
      name: storyline.result.name,
      profileStatus: appliedCodexProfileStatus,
      sourceNodeId: target.id,
      config: storyStorylineAttributeBuildConfig,
    });
    const updated = await deps.updateEntity({
      projectId: revision.projectId,
      id: target.id,
      label,
      summary,
      attributes,
    });

    await recordEntityRevision(deps, revision, 'update', target, updated);

    return updated;
  }

  const attributes = buildStoryEntityAttributes({
    draft,
    existingAttributes: undefined,
    name: storyline.result.name,
    profileStatus: appliedCodexProfileStatus,
    sourceNodeId: '',
    config: storyStorylineAttributeBuildConfig,
  });
  const created = await deps.createEntity({
    projectId: revision.projectId,
    kindId: 'quest',
    label,
    summary,
    visibility: appliedCodexVisibility,
    attributes,
  });

  await recordEntityRevision(deps, revision, 'create', null, created);

  return created;
}

// Logs one durable entity create/update. `before` is null for creates; revert keys on that.
async function recordEntityRevision(
  deps: StoryCompletionCodexApplyDependencies,
  revision: StoryCompletionRevisionContext,
  op: 'create' | 'update',
  before: StoryEntityRow | null,
  after: StoryEntityRow,
): Promise<void> {
  await deps.recordRevision({
    projectId: revision.projectId,
    sourceSessionId: revision.sessionId,
    sourceSceneKey: revision.sceneKey,
    targetKind: 'entity',
    targetId: after.id,
    op,
    before: before === null ? null : buildStoryEntityRevisionSlice(before),
    after: buildStoryEntityRevisionSlice(after),
  });
}

function resolveUpdateTarget(
  candidate: StoryCompletionCanonFact | StoryCompletionStorylineUpdate,
  existing: readonly StoryEntityRow[],
): StoryEntityRow | null {
  if (candidate.action !== 'update' || candidate.existingEntity === null) {
    return null;
  }

  return existing.find((entity) => entity.id === candidate.existingEntity!.id) ?? null;
}

export function applyCompletionCodexMergeUpdates(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const canonUpdates = new Map(input.canonFacts.map((item) => [item.id, item]));
  const storylineUpdates = new Map(input.storylineUpdates.map((item) => [item.id, item]));

  assertKnownCodexIds(
    [...canonUpdates.keys()],
    new Set(review.canonFacts.map((item) => item.id)),
    'canon fact',
  );
  assertKnownCodexIds(
    [...storylineUpdates.keys()],
    new Set(review.storylineUpdates.map((item) => item.id)),
    'storyline update',
  );

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    canonFacts: review.canonFacts.map((item) => {
      const update = canonUpdates.get(item.id);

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
    storylineUpdates: review.storylineUpdates.map((item) => {
      const update = storylineUpdates.get(item.id);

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

export function assertNoAppliedCompletionCodexEdits(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): void {
  const canonById = new Map(review.canonFacts.map((item) => [item.id, item]));

  for (const update of input.canonFacts) {
    const item = canonById.get(update.id);

    if (
      item?.appliedEntityId !== undefined &&
      (update.decision !== item.decision ||
        (update.action !== undefined && update.action !== item.action) ||
        (update.result !== undefined && isChangedJson(update.result, item.result)))
    ) {
      throw new RangeError('Applied completion canon fact cannot be edited.');
    }
  }

  const storylineById = new Map(review.storylineUpdates.map((item) => [item.id, item]));

  for (const update of input.storylineUpdates) {
    const item = storylineById.get(update.id);

    if (
      item?.appliedEntityId !== undefined &&
      (update.decision !== item.decision ||
        (update.action !== undefined && update.action !== item.action) ||
        (update.result !== undefined && isChangedJson(update.result, item.result)))
    ) {
      throw new RangeError('Applied completion storyline cannot be edited.');
    }
  }
}

export function collectCompletionCodexAppliedEntityIds(
  review: StoryCompletionReviewPacket,
): string[] {
  const ids = [
    ...review.canonFacts.map((item) => item.appliedEntityId),
    ...review.storylineUpdates.map((item) => item.appliedEntityId),
  ].filter((id): id is string => id !== undefined);

  return [...new Set(ids)];
}

export function listIncompleteCompletionCodexItems(review: StoryCompletionReviewPacket): string[] {
  return [
    ...review.canonFacts
      .filter(isApplicableCompletionCodexCandidate)
      .map((item) => `canon-fact:${item.id}`),
    ...review.storylineUpdates
      .filter(isApplicableCompletionCodexCandidate)
      .map((item) => `storyline:${item.id}`),
  ];
}

function isApplicableCompletionCodexCandidate(candidate: CompletionCodexCandidate): boolean {
  return (
    candidate.decision === 'approved' &&
    candidate.action !== 'skip' &&
    candidate.appliedEntityId === undefined
  );
}

function assertKnownCodexIds(
  ids: readonly string[],
  knownIds: ReadonlySet<string>,
  label: string,
): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion ${label}: ${missingId}.`);
  }
}

function isChangedJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) !== JSON.stringify(right);
}
