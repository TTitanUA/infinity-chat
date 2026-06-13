import type { Repositories } from '@main/db/repositories';
import type { BackgroundJobRow, MessageRow, SummaryRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { storySceneCheckpointJobType } from '@main/services/story-scene-checkpoints-service';
import type { StorySceneCheckpointSummarizer } from './story-scene-checkpoint-summarizer';
import { createStorySceneCheckpointSummarizer } from './story-scene-checkpoint-summarizer';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { projectStoryMessagesForMemoryVisible } from './story-message-projection';

export type StorySceneCheckpointWorkerResult =
  | {
      readonly status: 'created';
      readonly checkpointId: string;
      readonly messageCount: number;
      readonly rangeStartMessageId: string;
      readonly rangeEndMessageId: string;
    }
  | {
      readonly status: 'updated';
      readonly checkpointId: string;
      readonly messageCount: number;
      readonly rangeStartMessageId: string;
      readonly rangeEndMessageId: string;
    }
  | {
      readonly status: 'skipped';
      readonly reason: 'duplicate' | 'missing-range';
      readonly checkpointId: null;
      readonly messageCount: 0;
      readonly rangeStartMessageId: string | null;
      readonly rangeEndMessageId: string | null;
    };

export type StorySceneCheckpointWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: PostgresJobQueue;
  readonly adapterRegistry?: ProviderAdapterRegistry;
  readonly summarizer?: StorySceneCheckpointSummarizer;
};

type CheckpointJobDetails = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly rangeStartMessageId: string;
  readonly rangeEndMessageId: string;
  readonly checkpointId?: string;
  readonly turnStart?: number;
  readonly turnEnd?: number;
  readonly source?: 'background' | 'completion';
  readonly instructions?: string;
};

export async function claimAndRunStorySceneCheckpointJob(
  dependencies: StorySceneCheckpointWorkerDependencies,
): Promise<StorySceneCheckpointWorkerResult | null> {
  const job = await dependencies.jobQueue.claimNext([storySceneCheckpointJobType]);

  if (job === null) {
    return null;
  }

  try {
    const details = parseCheckpointJobDetails(job);

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.2,
      userStatus: 'Читаем закрытый фрагмент сцены',
    });

    const targetCheckpoint =
      details.checkpointId === undefined
        ? null
        : await dependencies.repositories.summaries.getStorySceneCheckpoint({
            id: details.checkpointId,
            projectId: details.projectId,
            sessionId: details.sessionId,
          });
    const duplicate =
      targetCheckpoint === null
        ? await findExistingCheckpoint(dependencies.repositories, details)
        : null;

    if (duplicate !== null) {
      const result = createSkippedResult('duplicate', details);
      await dependencies.jobQueue.complete(job.id, result);

      return result;
    }

    const messages = await loadRangeMessages(dependencies.repositories, details);

    if (messages.length === 0) {
      const result = createSkippedResult('missing-range', details);
      await dependencies.jobQueue.complete(job.id, result);

      return result;
    }

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.55,
      userStatus: 'Сжимаем фрагмент сцены',
    });

    const summarizer = resolveSummarizer(dependencies);
    const summary = await summarizer.summarize({
      projectId: details.projectId,
      sessionId: details.sessionId,
      messages: projectStoryMessagesForMemoryVisible(messages),
      ...(details.instructions === undefined ? {} : { instructions: details.instructions }),
    });

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.85,
      userStatus: 'Сохраняем сводку сцены',
    });

    const persisted =
      targetCheckpoint === null
        ? await dependencies.repositories.summaries.createSummary({
            projectId: details.projectId,
            sessionId: details.sessionId,
            kind: 'range',
            content: summary.content,
            rangeStartMessageId: details.rangeStartMessageId,
            rangeEndMessageId: details.rangeEndMessageId,
            metadata: buildCheckpointMetadata(details),
          })
        : await dependencies.repositories.summaries.updateStorySceneCheckpoint({
            id: targetCheckpoint.id,
            projectId: details.projectId,
            sessionId: details.sessionId,
            content: summary.content,
            metadataPatch: {
              ...buildCheckpointMetadata(details),
              reviewStatus: 'pending',
              editedByUser: false,
              excludedFromCompletion: false,
              ...(details.instructions === undefined
                ? { regenerationInstructions: undefined }
                : { regenerationInstructions: details.instructions }),
            },
          });
    const result =
      targetCheckpoint === null
        ? createPersistedResult('created', persisted, messages, details)
        : createPersistedResult('updated', persisted, messages, details);

    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}

function resolveSummarizer(
  dependencies: StorySceneCheckpointWorkerDependencies,
): StorySceneCheckpointSummarizer {
  if (dependencies.summarizer !== undefined) {
    return dependencies.summarizer;
  }

  if (dependencies.adapterRegistry === undefined) {
    throw new Error('Story scene checkpoint worker requires a summarizer or provider registry.');
  }

  return createStorySceneCheckpointSummarizer({
    repositories: dependencies.repositories,
    adapterRegistry: dependencies.adapterRegistry,
  });
}

function parseCheckpointJobDetails(job: BackgroundJobRow): CheckpointJobDetails {
  if (job.project_id === null || job.session_id === null) {
    throw new Error('Story scene checkpoint job requires project and session scope.');
  }

  const details = isRecord(job.details_json) ? job.details_json : {};
  const rangeStartMessageId = readRequiredString(details.rangeStartMessageId);
  const rangeEndMessageId = readRequiredString(details.rangeEndMessageId);
  const checkpointId = readString(details.checkpointId);
  const turnStart = readPositiveInteger(details.turnStart);
  const turnEnd = readPositiveInteger(details.turnEnd);
  const instructions = readString(details.instructions);

  return {
    projectId: readString(details.projectId) ?? job.project_id,
    sessionId: readString(details.sessionId) ?? job.session_id,
    rangeStartMessageId,
    rangeEndMessageId,
    ...(checkpointId === undefined ? {} : { checkpointId }),
    ...(turnStart === undefined ? {} : { turnStart }),
    ...(turnEnd === undefined ? {} : { turnEnd }),
    ...(details.source === 'completion' ? { source: 'completion' as const } : {}),
    ...(instructions === undefined ? {} : { instructions }),
  };
}

async function findExistingCheckpoint(
  repositories: Repositories,
  details: CheckpointJobDetails,
): Promise<SummaryRow | null> {
  const checkpoints = await repositories.summaries.listStorySceneCheckpoints({
    projectId: details.projectId,
    sessionId: details.sessionId,
  });

  return (
    checkpoints.find(
      (checkpoint) =>
        checkpoint.range_start_message_id === details.rangeStartMessageId &&
        checkpoint.range_end_message_id === details.rangeEndMessageId,
    ) ?? null
  );
}

async function loadRangeMessages(
  repositories: Repositories,
  details: CheckpointJobDetails,
): Promise<MessageRow[]> {
  const recentMessages = await repositories.messages.listRecentMessages(details.sessionId, 200);
  const start = recentMessages.find((message) => message.id === details.rangeStartMessageId);
  const end = recentMessages.find((message) => message.id === details.rangeEndMessageId);

  if (start === undefined || end === undefined || start.order_index > end.order_index) {
    return [];
  }

  return recentMessages.filter(
    (message) =>
      message.status === 'complete' &&
      message.order_index >= start.order_index &&
      message.order_index <= end.order_index,
  );
}

function buildCheckpointMetadata(details: CheckpointJobDetails): Record<string, unknown> {
  return {
    domain: 'story-scene-checkpoint',
    formatVersion: 1,
    reviewStatus: 'pending',
    editedByUser: false,
    excludedFromCompletion: false,
    sceneId: details.sessionId,
    turnStart: details.turnStart,
    turnEnd: details.turnEnd,
    messageStartId: details.rangeStartMessageId,
    messageEndId: details.rangeEndMessageId,
    sealed: true,
    source: details.source ?? 'background',
    memoryExtractComparison: [],
  };
}

function createPersistedResult(
  status: 'created' | 'updated',
  checkpoint: SummaryRow,
  messages: readonly MessageRow[],
  details: CheckpointJobDetails,
): StorySceneCheckpointWorkerResult {
  return {
    status,
    checkpointId: checkpoint.id,
    messageCount: messages.length,
    rangeStartMessageId: details.rangeStartMessageId,
    rangeEndMessageId: details.rangeEndMessageId,
  };
}

function createSkippedResult(
  reason: 'duplicate' | 'missing-range',
  details: CheckpointJobDetails,
): StorySceneCheckpointWorkerResult {
  return {
    status: 'skipped',
    reason,
    checkpointId: null,
    messageCount: 0,
    rangeStartMessageId: details.rangeStartMessageId,
    rangeEndMessageId: details.rangeEndMessageId,
  };
}

function readRequiredString(value: unknown): string {
  const parsed = readString(value);

  if (parsed === undefined) {
    throw new Error('Story scene checkpoint job has invalid message range.');
  }

  return parsed;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function readPositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
