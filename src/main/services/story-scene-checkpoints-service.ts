import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { Repositories } from '@main/db/repositories';
import type { BackgroundJobRow, JsonValue, SummaryRow, TimestampValue } from '@main/db/schema';
import { selectStorySceneCheckpointRange } from '@main/story/story-scene-checkpoint-ranges';
import {
  regenerateStorySceneCheckpointInputSchema,
  storySceneCheckpointDtoSchema,
  storySceneCheckpointItemScopeInputSchema,
  storySceneCheckpointMetadataSchema,
  storySceneCheckpointScopeInputSchema,
  updateStorySceneCheckpointInputSchema,
  type StorySceneCheckpointDto,
} from '@shared/story-scene-checkpoints';
import type { IpcRequest, IpcResponse } from '@shared/ipc';

export const storySceneCheckpointJobType = 'story.scene.checkpoint.summary';

export type StorySceneCheckpointEnqueueResult =
  | {
      readonly status: 'enqueued';
      readonly range: {
        readonly rangeStartMessageId: string;
        readonly rangeEndMessageId: string;
      };
    }
  | {
      readonly status: 'skipped';
      readonly reason: 'no-job-queue' | 'no-range' | 'duplicate-active-job';
    };

export type StorySceneCheckpointsService = ReturnType<typeof createStorySceneCheckpointsService>;

export function createStorySceneCheckpointsService(
  repositories: Repositories,
  dependencies: {
    readonly jobQueue?: Pick<PostgresJobQueue, 'enqueue' | 'listActive'>;
  } = {},
) {
  return {
    async list(
      input: IpcRequest<'storySceneCheckpoints:list'>,
    ): Promise<IpcResponse<'storySceneCheckpoints:list'>> {
      const parsed = storySceneCheckpointScopeInputSchema.parse(input);
      const rows = await repositories.summaries.listStorySceneCheckpoints(parsed);

      return rows.map(mapStorySceneCheckpointRow);
    },

    async update(
      input: IpcRequest<'storySceneCheckpoints:update'>,
    ): Promise<IpcResponse<'storySceneCheckpoints:update'>> {
      const parsed = updateStorySceneCheckpointInputSchema.parse(input);
      const metadataPatch = {
        ...(parsed.reviewStatus === undefined ? {} : { reviewStatus: parsed.reviewStatus }),
        ...(parsed.excludedFromCompletion === undefined
          ? {}
          : { excludedFromCompletion: parsed.excludedFromCompletion }),
        ...(parsed.content === undefined
          ? {}
          : { editedByUser: true, reviewStatus: parsed.reviewStatus ?? 'edited' }),
      };
      const row = await repositories.summaries.updateStorySceneCheckpoint({
        id: parsed.checkpointId,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        ...(parsed.content === undefined ? {} : { content: parsed.content }),
        metadataPatch,
      });

      return mapStorySceneCheckpointRow(row);
    },

    async approve(
      input: IpcRequest<'storySceneCheckpoints:approve'>,
    ): Promise<IpcResponse<'storySceneCheckpoints:approve'>> {
      const parsed = storySceneCheckpointItemScopeInputSchema.parse(input);
      const row = await repositories.summaries.updateStorySceneCheckpoint({
        id: parsed.checkpointId,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        metadataPatch: { reviewStatus: 'approved', excludedFromCompletion: false },
      });

      return mapStorySceneCheckpointRow(row);
    },

    async exclude(
      input: IpcRequest<'storySceneCheckpoints:exclude'>,
    ): Promise<IpcResponse<'storySceneCheckpoints:exclude'>> {
      const parsed = storySceneCheckpointItemScopeInputSchema.parse(input);
      const row = await repositories.summaries.updateStorySceneCheckpoint({
        id: parsed.checkpointId,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        metadataPatch: { reviewStatus: 'excluded', excludedFromCompletion: true },
      });

      return mapStorySceneCheckpointRow(row);
    },

    async regenerate(
      input: IpcRequest<'storySceneCheckpoints:regenerate'>,
    ): Promise<IpcResponse<'storySceneCheckpoints:regenerate'>> {
      const parsed = regenerateStorySceneCheckpointInputSchema.parse(input);
      const checkpoint = await repositories.summaries.getStorySceneCheckpoint({
        id: parsed.checkpointId,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });

      if (checkpoint === null) {
        throw new RangeError('Story scene checkpoint summary is unavailable.');
      }

      if (
        dependencies.jobQueue !== undefined &&
        checkpoint.range_start_message_id !== null &&
        checkpoint.range_end_message_id !== null
      ) {
        const activeJobs = await dependencies.jobQueue.listActive();
        const hasDuplicate = activeJobs.some((job) => {
          const details = normalizeMetadata(job.details_json);

          return (
            job.type === storySceneCheckpointJobType &&
            job.session_id === parsed.sessionId &&
            details.checkpointId === parsed.checkpointId
          );
        });

        if (!hasDuplicate) {
          await dependencies.jobQueue.enqueue({
            type: storySceneCheckpointJobType,
            scopeType: 'session',
            projectId: parsed.projectId,
            sessionId: parsed.sessionId,
            userStatus: 'Перегенерируем сводку сцены',
            details: {
              checkpointId: parsed.checkpointId,
              projectId: parsed.projectId,
              sessionId: parsed.sessionId,
              rangeStartMessageId: checkpoint.range_start_message_id,
              rangeEndMessageId: checkpoint.range_end_message_id,
              instructions: parsed.instructions,
              source: normalizeMetadata(checkpoint.metadata_json).source ?? 'background',
            },
            maxAttempts: 3,
          });
        }
      }

      const row = await repositories.summaries.updateStorySceneCheckpoint({
        id: parsed.checkpointId,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        metadataPatch: {
          regenerationInstructions: parsed.instructions,
          reviewStatus: 'pending',
        },
      });

      return mapStorySceneCheckpointRow(row);
    },

    async enqueueDueCheckpoint(input: {
      readonly projectId: string;
      readonly sessionId: string;
    }): Promise<StorySceneCheckpointEnqueueResult> {
      if (dependencies.jobQueue === undefined) {
        return { status: 'skipped', reason: 'no-job-queue' };
      }

      const parsed = storySceneCheckpointScopeInputSchema.parse(input);
      const [messages, checkpoints] = await Promise.all([
        repositories.messages.listRecentMessages(parsed.sessionId, 200),
        repositories.summaries.listStorySceneCheckpoints(parsed),
      ]);
      const range = selectStorySceneCheckpointRange({
        latestCheckpointEndMessageId: checkpoints.at(-1)?.range_end_message_id ?? null,
        messages,
        mode: 'play',
      });

      if (range === null) {
        return { status: 'skipped', reason: 'no-range' };
      }

      const activeJobs = await dependencies.jobQueue.listActive();

      if (hasActiveCheckpointJob(activeJobs, parsed.sessionId, range)) {
        return { status: 'skipped', reason: 'duplicate-active-job' };
      }

      await dependencies.jobQueue.enqueue({
        type: storySceneCheckpointJobType,
        scopeType: 'session',
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        userStatus: 'Готовим сводку сцены',
        details: {
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          rangeStartMessageId: range.rangeStartMessageId,
          rangeEndMessageId: range.rangeEndMessageId,
          turnStart: range.turnStart,
          turnEnd: range.turnEnd,
          source: 'background',
        },
        maxAttempts: 3,
      });

      return {
        status: 'enqueued',
        range: {
          rangeStartMessageId: range.rangeStartMessageId,
          rangeEndMessageId: range.rangeEndMessageId,
        },
      };
    },
  };
}

function mapStorySceneCheckpointRow(row: SummaryRow): StorySceneCheckpointDto {
  const metadata = storySceneCheckpointMetadataSchema.parse({
    domain: 'story-scene-checkpoint',
    messageEndId: row.range_end_message_id ?? undefined,
    messageStartId: row.range_start_message_id ?? undefined,
    sceneId: row.session_id ?? undefined,
    ...normalizeMetadata(row.metadata_json),
  });

  return storySceneCheckpointDtoSchema.parse({
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    content: row.content,
    rangeStartMessageId: row.range_start_message_id,
    rangeEndMessageId: row.range_end_message_id,
    createdAt: timestampToString(row.created_at),
    updatedAt: timestampToString(row.updated_at),
    metadata,
  });
}

function hasActiveCheckpointJob(
  jobs: readonly BackgroundJobRow[],
  sessionId: string,
  range: {
    readonly rangeStartMessageId: string;
    readonly rangeEndMessageId: string;
  },
): boolean {
  return jobs.some((job) => {
    const details = normalizeMetadata(job.details_json);

    return (
      job.type === storySceneCheckpointJobType &&
      job.session_id === sessionId &&
      details.rangeStartMessageId === range.rangeStartMessageId &&
      details.rangeEndMessageId === range.rangeEndMessageId
    );
  });
}

function normalizeMetadata(value: JsonValue | unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};
}

function timestampToString(value: TimestampValue): string {
  return value instanceof Date ? value.toISOString() : value;
}
