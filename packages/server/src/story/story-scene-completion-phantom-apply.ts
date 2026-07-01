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
  type StoryCompletionPhantomChange,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  type StoryCompletionReviewStep,
} from '@shared/story-completion';

/**
 * Scene-completion apply path for durable PHANTOMS (Ф5, рефлексия→фантом): promotes what a witness
 * (holder) learned/perceived into the project-scope subjective layer as a `kind=phantom` row. Two
 * shapes (`subjectKind`): 'attribute' — pinned to a target's real ATTRIBUTE via `aboutAttribute`
 * (`targetEntityId` set); 'proposition' — a holder's belief about a CAUSE/EVENT, not about anyone's
 * attribute (`targetEntityId=null`, `aboutAttribute=null`). Content is INDEPENDENT of truth (decision
 * 2b) — a false phantom persists as-is and the perspectives panel badges it «неверно» (attribute
 * shape only; propositions have no truth snapshot to badge against).
 * Review-gated, logged as a `subjective` revision so the scene can be reverted (by `source_scene_key`).
 * Folds into the same `durable` review step as relations/attributes/beliefs.
 */

export const STORY_PHANTOM_STATE_KEY_PREFIX = 'phantom';
const STORY_PHANTOM_PROPOSITION_STATE_KEY_SEGMENT = 'proposition';
const STORY_PHANTOM_PROPOSITION_SLUG_MAX_LENGTH = 80;

// Стабильный ключ фантома per (holder, target, attribute): повторное узнавание того же атрибута
// обновляет тот же L2-фантом, а не плодит новые.
export function storyPhantomStateKey(attributeKey: string): string {
  return `${STORY_PHANTOM_STATE_KEY_PREFIX}:${attributeKey.trim()}`;
}

// Ключ фантома-убеждения о событии (subjectKind='proposition'): у него нет attributeKey, поэтому
// ключ строится из нормализованного слага самой формулировки убеждения (summary). Дедуп неточный —
// то же убеждение слово-в-слово обновит ту же строку, перефразированное создаст новую — это
// осознанно приемлемо (нет attributeKey, за который можно зацепиться детерминированно).
export function storyPhantomPropositionStateKey(summary: string): string {
  return `${STORY_PHANTOM_STATE_KEY_PREFIX}:${STORY_PHANTOM_PROPOSITION_STATE_KEY_SEGMENT}:${slugifyStoryPhantomProposition(summary)}`;
}

// lowercase + ё→е + всё, что не буква/цифра, → '-' + обрезка повторов/краёв + кап длины.
function slugifyStoryPhantomProposition(summary: string): string {
  const slug = summary
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replaceAll(/[^\p{L}\p{N}]+/gu, '-')
    .replaceAll(/^-+|-+$/g, '');

  return slug.slice(0, STORY_PHANTOM_PROPOSITION_SLUG_MAX_LENGTH).replaceAll(/-+$/g, '');
}

export type StoryCompletionPhantomApplyDependencies = {
  readonly listStatesForHolders: (
    input: ListStorySubjectiveStatesForHoldersInput,
  ) => Promise<readonly StorySubjectiveStateRow[]>;
  readonly upsertState: (
    input: UpsertStorySubjectiveStateInput,
  ) => Promise<StorySubjectiveStateRow>;
  readonly recordRevision: (input: RecordStoryRevisionInput) => Promise<unknown>;
};

type PhantomRevisionContext = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sceneKey: string;
};

export async function applyStoryCompletionPhantomChanges(input: {
  readonly deps: StoryCompletionPhantomApplyDependencies;
  readonly projectId: string;
  readonly sceneKey: string;
  readonly review: StoryCompletionReviewPacket;
  readonly step: StoryCompletionReviewStep | 'all';
}): Promise<{
  readonly appliedStateIds: readonly string[];
  readonly review: StoryCompletionReviewPacket;
}> {
  const apply = input.step === 'all' || input.step === 'durable';

  if (!apply) {
    return { appliedStateIds: [], review: input.review };
  }

  const revision: PhantomRevisionContext = {
    projectId: input.projectId,
    sessionId: input.review.sessionId,
    sceneKey: input.sceneKey,
  };
  const appliedStateIds: string[] = [];
  const nextPhantomChanges: StoryCompletionPhantomChange[] = [];
  const holderRows = new Map<string, StorySubjectiveStateRow[]>();

  for (const change of input.review.phantomChanges) {
    if (!isApplicablePhantomCandidate(change)) {
      nextPhantomChanges.push(change);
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

    const applied = await applyPhantomChange(input.deps, revision, change, holderRows);
    appliedStateIds.push(applied.id);
    nextPhantomChanges.push({ ...change, appliedStateId: applied.id });
  }

  const review = storyCompletionReviewPacketSchema.parse({
    ...input.review,
    phantomChanges: nextPhantomChanges,
  });

  return { appliedStateIds, review };
}

async function applyPhantomChange(
  deps: StoryCompletionPhantomApplyDependencies,
  revision: PhantomRevisionContext,
  change: StoryCompletionPhantomChange,
  holderRows: Map<string, StorySubjectiveStateRow[]>,
): Promise<StorySubjectiveStateRow> {
  const isProposition = change.result.subjectKind === 'proposition';
  // Proposition-фантомы не привязаны к цели/атрибуту: targetEntityId=null, aboutAttribute=null,
  // ключ строится из слага формулировки убеждения, а не из attributeKey (его нет).
  const stateKey = isProposition
    ? storyPhantomPropositionStateKey(change.result.summary)
    : storyPhantomStateKey(change.result.attributeKey);
  const targetEntityId = isProposition ? null : change.result.targetEntityId;
  const identity = normalizeStorySubjectiveIdentity({
    holderEntityId: change.result.holderEntityId,
    targetEntityId,
    kind: 'phantom',
    stateKey,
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
    targetEntityId,
    kind: 'phantom',
    stateKey,
    value: {
      summary: change.result.summary,
      evidence: change.result.note.trim().length === 0 ? [] : [change.result.note.trim()],
      confidence: change.result.confidence,
      polarity: 0,
      band: null,
      details: {},
      // L2→L1 связь: attribute-фантом привязан к реальному атрибуту цели → панель перспектив и
      // whoKnows оценивают его против правды (correct/wrong/partial). Proposition-фантом ни к чему
      // не привязан — aboutAttribute=null, вердикт «верно/неверно» для него не строится.
      aboutAttribute: isProposition ? null : change.result.attributeKey,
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

export function applyCompletionPhantomMergeUpdates(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const updates = new Map(input.phantomChanges.map((item) => [item.id, item]));

  assertKnownPhantomIds([...updates.keys()], new Set(review.phantomChanges.map((item) => item.id)));

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    phantomChanges: review.phantomChanges.map((item) => {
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

export function assertNoAppliedCompletionPhantomEdits(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): void {
  const byId = new Map(review.phantomChanges.map((item) => [item.id, item]));

  for (const update of input.phantomChanges) {
    const item = byId.get(update.id);

    if (
      item?.appliedStateId !== undefined &&
      (update.decision !== item.decision ||
        (update.action !== undefined && update.action !== item.action) ||
        (update.result !== undefined &&
          JSON.stringify(update.result) !== JSON.stringify(item.result)))
    ) {
      throw new RangeError('Applied completion phantom change cannot be edited.');
    }
  }
}

export function listIncompleteCompletionPhantomItems(
  review: StoryCompletionReviewPacket,
): string[] {
  return review.phantomChanges
    .filter(isApplicablePhantomCandidate)
    .map((item) => `phantom:${item.id}`);
}

function isApplicablePhantomCandidate(change: StoryCompletionPhantomChange): boolean {
  return (
    change.decision === 'approved' && change.action !== 'skip' && change.appliedStateId === undefined
  );
}

function assertKnownPhantomIds(ids: readonly string[], knownIds: ReadonlySet<string>): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion phantom change: ${missingId}.`);
  }
}
