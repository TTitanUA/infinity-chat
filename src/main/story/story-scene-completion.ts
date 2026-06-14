import { createId } from '@main/db/ids';
import type { Repositories } from '@main/db/repositories';
import type { MemoryCandidateRow, MemoryItemRow, MessageRow } from '@main/db/schema';
import { storySceneCheckpointMetadataSchema } from '@shared/story-scene-checkpoints';
import type {
  StoryCompletionCanonEvent,
  StoryCompletionMemoryPromotion,
  StoryCompletionReviewPacket,
} from '@shared/story-completion';
import { storyCompletionTextMaxLength } from '@shared/story-completion';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import { projectStoryMessageForMemoryVisible } from './story-message-projection';

export type BuildStorySceneCompletionReviewInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
  readonly completedAt: string;
  readonly checkpointSummaries?: readonly StorySceneCompletionCheckpointSummary[];
};

export type StorySceneCompletionCheckpointSummary = {
  readonly id: string;
  readonly content: string;
};

const completionSummaryTruncationNotice =
  '\n\n[Сводка обрезана до лимита ревью. Полные checkpoint-сводки остаются доступны отдельно.]';

export async function buildStorySceneCompletionReview(
  repositories: Repositories,
  input: BuildStorySceneCompletionReviewInput,
): Promise<StoryCompletionReviewPacket> {
  const [recentMessages, snapshot, sessionMemory, candidates, sessionEvents] = await Promise.all([
    repositories.messages.listRecentMessages(input.sessionId, 30),
    repositories.storyState.getCurrentSnapshot({
      projectId: input.projectId,
      sessionId: input.sessionId,
    }),
    repositories.memory.listActiveMemory({
      scopeType: 'session',
      projectId: input.projectId,
      sessionId: input.sessionId,
    }),
    repositories.memory.listCandidates({
      projectId: input.projectId,
      sessionId: input.sessionId,
      status: 'pending',
    }),
    repositories.storyCodex.listEvents({
      projectId: input.projectId,
      sessionId: input.sessionId,
      includeArchived: false,
    }),
  ]);
  const completedMessages = recentMessages.filter(
    (message) =>
      message.status === 'complete' && (message.role === 'user' || message.role === 'assistant'),
  );
  const currentSceneCandidates = await filterCurrentSceneCandidates(repositories, {
    candidates,
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const lastMessage = completedMessages.at(-1) ?? null;
  const sceneSummary = buildSceneSummary({
    checkpointSummaries: input.checkpointSummaries ?? [],
    messages: completedMessages,
    sessionTitle: input.sessionTitle,
    storySettings: input.storySettings,
  });

  return {
    version: 1,
    id: createId(),
    status: 'pending',
    projectId: input.projectId,
    sessionId: input.sessionId,
    createdAt: input.completedAt,
    updatedAt: input.completedAt,
    completedAt: input.completedAt,
    source: {
      lastMessageId: lastMessage?.id ?? null,
      stateSnapshotId: snapshot?.id ?? null,
      summaryId: input.checkpointSummaries?.at(-1)?.id ?? null,
    },
    sceneSummary: {
      text: sceneSummary,
      decision: 'approved',
    },
    memoryPromotions: [
      ...sessionMemory.map(memoryItemToPromotion),
      ...currentSceneCandidates.map(candidateToPromotion),
    ],
    canonEvents: sessionEvents.map(
      (event): StoryCompletionCanonEvent => ({
        id: createId(),
        sourceEventId: event.id,
        summary: event.summary,
        storyTime: event.story_time,
        sceneKey: event.scene_key ?? input.sessionTitle,
        entityLinks: event.entity_links.map((link) => ({
          entityId: link.entity_id,
          role: link.role,
        })),
        decision: 'approved',
      }),
    ),
    patchNotes: [],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };
}

async function filterCurrentSceneCandidates(
  repositories: Repositories,
  input: {
    readonly candidates: readonly MemoryCandidateRow[];
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<readonly MemoryCandidateRow[]> {
  const sessionCandidates = input.candidates.filter(
    (candidate) =>
      candidate.scope_type === 'session' &&
      candidate.project_id === input.projectId &&
      candidate.session_id === input.sessionId &&
      candidate.source_message_id !== null,
  );
  const sourceMessages = await Promise.all(
    sessionCandidates.map((candidate) =>
      repositories.messages.getMessage(candidate.source_message_id!),
    ),
  );

  return sessionCandidates.filter((candidate, index) => {
    const sourceMessage = sourceMessages[index];

    return (
      sourceMessage !== undefined &&
      sourceMessage !== null &&
      sourceMessage.project_id === input.projectId &&
      sourceMessage.session_id === input.sessionId &&
      sourceMessage.status === 'complete' &&
      (sourceMessage.role === 'user' || sourceMessage.role === 'assistant') &&
      sourceMessage.id === candidate.source_message_id
    );
  });
}

function buildSceneSummary(input: {
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly messages: readonly MessageRow[];
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
}): string {
  const setup = input.storySettings.sceneSetup;
  const hasCheckpointSummaries = input.checkpointSummaries.length > 0;
  const latest = hasCheckpointSummaries
    ? ''
    : input.messages
        .slice(-4)
        .map((message) => {
          const projectedMessage = projectStoryMessageForMemoryVisible(message);

          return `${projectedMessage.role === 'assistant' ? 'Нарратор' : 'Игрок'}: ${
            projectedMessage.content
          }`;
        })
        .join('\n');
  const heading = setup?.location ? `${input.sessionTitle}: ${setup.location}` : input.sessionTitle;
  const opening = setup?.openingSituation ? `Старт: ${setup.openingSituation}` : '';
  const checkpointSummary =
    !hasCheckpointSummaries
      ? ''
      : [
          'Сжатые фрагменты сцены:',
          ...input.checkpointSummaries.map(
            (checkpoint, index) => `${index + 1}. ${checkpoint.content}`,
          ),
        ].join('\n');

  return fitCompletionSummaryText(
    [heading, opening, checkpointSummary, latest].filter(Boolean).join('\n').trim() ||
      input.sessionTitle,
  );
}

function fitCompletionSummaryText(value: string): string {
  const trimmed = value.trim();

  if (trimmed.length <= storyCompletionTextMaxLength) {
    return trimmed;
  }

  const prefixLength = Math.max(
    1,
    storyCompletionTextMaxLength - completionSummaryTruncationNotice.length,
  );

  return `${trimmed.slice(0, prefixLength).trimEnd()}${completionSummaryTruncationNotice}`;
}

export function mapStorySceneCheckpointSummariesForCompletion(
  rows: readonly {
    readonly id: string;
    readonly content: string;
    readonly metadata_json: unknown;
  }[],
): StorySceneCompletionCheckpointSummary[] {
  return rows.flatMap((row) => {
    const parsed = storySceneCheckpointMetadataSchema.safeParse(row.metadata_json);

    if (!parsed.success) {
      return [];
    }

    if (
      parsed.data.excludedFromCompletion ||
      parsed.data.reviewStatus === 'excluded' ||
      parsed.data.reviewStatus === 'error'
    ) {
      return [];
    }

    return [{ id: row.id, content: row.content }];
  });
}

function memoryItemToPromotion(item: MemoryItemRow): StoryCompletionMemoryPromotion {
  return {
    id: createId(),
    source: 'session-memory',
    sourceMemoryItemId: item.id,
    content: item.content,
    type: item.type,
    priority: item.priority,
    pinned: item.pinned === true,
    confidence: item.confidence,
    decision: 'approved',
  };
}

function candidateToPromotion(candidate: MemoryCandidateRow): StoryCompletionMemoryPromotion {
  return {
    id: createId(),
    source: 'candidate',
    sourceCandidateId: candidate.id,
    content: candidate.content,
    type: candidate.type,
    priority: 0,
    pinned: false,
    confidence: candidate.confidence,
    decision: 'approved',
  };
}
