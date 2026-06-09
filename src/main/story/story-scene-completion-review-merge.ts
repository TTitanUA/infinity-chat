import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionMemoryPromotion,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';

export function mergeStoryCompletionReview(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const memoryUpdates = new Map(input.memoryPromotions.map((item) => [item.id, item]));
  const canonUpdates = new Map(input.canonEvents.map((item) => [item.id, item]));
  const patchUpdates = new Map(input.patchNotes.map((item) => [item.id, item]));
  assertKnownIds(
    [...memoryUpdates.keys()],
    new Set(review.memoryPromotions.map((item) => item.id)),
    'memory promotion',
  );
  assertKnownIds(
    [...canonUpdates.keys()],
    new Set(review.canonEvents.map((item) => item.id)),
    'canon event',
  );
  assertKnownIds(
    [...patchUpdates.keys()],
    new Set(review.patchNotes.map((item) => item.id)),
    'patch note',
  );

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    sceneSummary:
      input.sceneSummary === undefined
        ? review.sceneSummary
        : {
            ...review.sceneSummary,
            ...input.sceneSummary,
          },
    memoryPromotions: review.memoryPromotions.map((item) => {
      const update = memoryUpdates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.content === undefined ? {} : { content: update.content }),
        ...(update.type === undefined ? {} : { type: update.type }),
        ...(update.priority === undefined ? {} : { priority: update.priority }),
        ...(update.pinned === undefined ? {} : { pinned: update.pinned }),
      };
    }),
    canonEvents: review.canonEvents.map((item) => {
      const update = canonUpdates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.summary === undefined ? {} : { summary: update.summary }),
        ...(update.storyTime === undefined ? {} : { storyTime: update.storyTime }),
        ...(update.sceneKey === undefined ? {} : { sceneKey: update.sceneKey }),
        ...(update.entityLinks === undefined ? {} : { entityLinks: update.entityLinks }),
      };
    }),
    patchNotes: review.patchNotes.map((item) => {
      const update = patchUpdates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.summary === undefined ? {} : { summary: update.summary }),
      };
    }),
  });
}

export function toProjectCompletionMemoryType(
  type: StoryCompletionMemoryPromotion['type'],
): Exclude<StoryCompletionMemoryPromotion['type'], 'session-state'> | 'project-state' {
  return type === 'session-state' ? 'project-state' : type;
}

function assertKnownIds(
  ids: readonly string[],
  knownIds: ReadonlySet<string>,
  label: string,
): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion ${label}: ${missingId}.`);
  }
}
