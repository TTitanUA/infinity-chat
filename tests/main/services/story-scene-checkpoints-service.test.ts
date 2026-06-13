// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStorySceneCheckpointsService } from '@main/services/story-scene-checkpoints-service';
import type { Repositories } from '@main/db/repositories';
import type { BackgroundJobRow, MessageRow, SummaryRow } from '@main/db/schema';

const timestamp = '2026-05-24T10:00:00.000Z';

describe('story scene checkpoints service', () => {
  it('lists story scene checkpoints as DTOs', async () => {
    const { repositories } = createRepositoriesMock({
      checkpoints: [
        summaryRow({
          id: 'checkpoint-1',
          content: 'Что произошло: Алина спорит с Артемом.',
        }),
      ],
    });
    const service = createStorySceneCheckpointsService(repositories);

    await expect(
      service.list({ projectId: 'story-project-1', sessionId: 'scene-1' }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: 'checkpoint-1',
        content: 'Что произошло: Алина спорит с Артемом.',
        metadata: expect.objectContaining({
          domain: 'story-scene-checkpoint',
          reviewStatus: 'pending',
        }),
      }),
    ]);
  });

  it('enqueues a checkpoint job for two sealed turns while excluding latest mutable answer', async () => {
    const { jobQueue, repositories } = createRepositoriesMock({
      messages: [
        message('user-1', 'user', 0),
        message('assistant-1', 'assistant', 1),
        message('user-2', 'user', 2),
        message('assistant-2', 'assistant', 3),
        message('user-3', 'user', 4),
        message('assistant-3', 'assistant', 5),
      ],
    });
    const service = createStorySceneCheckpointsService(repositories, { jobQueue });

    const result = await service.enqueueDueCheckpoint({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result).toMatchObject({
      status: 'enqueued',
      range: {
        rangeStartMessageId: 'user-1',
        rangeEndMessageId: 'assistant-2',
      },
    });
    expect(jobQueue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'story.scene.checkpoint.summary',
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        details: expect.objectContaining({
          rangeStartMessageId: 'user-1',
          rangeEndMessageId: 'assistant-2',
          source: 'background',
        }),
      }),
    );
  });

  it('skips enqueue when only one sealed turn exists', async () => {
    const { jobQueue, repositories } = createRepositoriesMock({
      messages: [
        message('user-1', 'user', 0),
        message('assistant-1', 'assistant', 1),
        message('user-2', 'user', 2),
        message('assistant-2', 'assistant', 3),
      ],
    });
    const service = createStorySceneCheckpointsService(repositories, { jobQueue });

    await expect(
      service.enqueueDueCheckpoint({ projectId: 'story-project-1', sessionId: 'scene-1' }),
    ).resolves.toEqual({ status: 'skipped', reason: 'no-range' });
    expect(jobQueue.enqueue).not.toHaveBeenCalled();
  });

  it('skips duplicate active checkpoint jobs for the same range', async () => {
    const { jobQueue, repositories } = createRepositoriesMock({
      activeJobs: [
        backgroundJob({
          details_json: {
            rangeStartMessageId: 'user-1',
            rangeEndMessageId: 'assistant-2',
            source: 'background',
          },
        }),
      ],
      messages: [
        message('user-1', 'user', 0),
        message('assistant-1', 'assistant', 1),
        message('user-2', 'user', 2),
        message('assistant-2', 'assistant', 3),
        message('user-3', 'user', 4),
        message('assistant-3', 'assistant', 5),
      ],
    });
    const service = createStorySceneCheckpointsService(repositories, { jobQueue });

    await expect(
      service.enqueueDueCheckpoint({ projectId: 'story-project-1', sessionId: 'scene-1' }),
    ).resolves.toEqual({ status: 'skipped', reason: 'duplicate-active-job' });
    expect(jobQueue.enqueue).not.toHaveBeenCalled();
  });
});

function createRepositoriesMock(
  input: {
    readonly activeJobs?: readonly BackgroundJobRow[];
    readonly checkpoints?: readonly SummaryRow[];
    readonly messages?: readonly MessageRow[];
  } = {},
) {
  const checkpoints = input.checkpoints ?? [];
  const messages = input.messages ?? [];
  const jobQueue = {
    enqueue: vi.fn(async (jobInput) => backgroundJob({ ...jobInput, status: 'queued' })),
    listActive: vi.fn(async () => input.activeJobs ?? []),
  };
  const repositories = {
    messages: {
      listRecentMessages: vi.fn(async () => messages),
    },
    summaries: {
      listStorySceneCheckpoints: vi.fn(async () => checkpoints),
      updateStorySceneCheckpoint: vi.fn(async (updateInput) =>
        summaryRow({
          id: updateInput.id,
          content: updateInput.content ?? 'Updated checkpoint.',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'pending',
            editedByUser: false,
            excludedFromCompletion: false,
            ...updateInput.metadataPatch,
          },
        }),
      ),
    },
  } as unknown as Repositories;

  return { jobQueue, repositories };
}

function message(id: string, role: 'user' | 'assistant', orderIndex: number): MessageRow {
  return {
    id,
    project_id: 'story-project-1',
    session_id: 'scene-1',
    order_index: orderIndex,
    role,
    status: 'complete',
    content: `${role} ${orderIndex}`,
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
  };
}

function summaryRow(overrides: Partial<SummaryRow> = {}): SummaryRow {
  return {
    id: 'checkpoint-1',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    kind: 'range',
    status: 'active',
    content: 'Что произошло: Алина спорит с Артемом.',
    range_start_message_id: 'user-1',
    range_end_message_id: 'assistant-2',
    metadata_json: {
      domain: 'story-scene-checkpoint',
      formatVersion: 1,
      reviewStatus: 'pending',
      editedByUser: false,
      excludedFromCompletion: false,
    },
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function backgroundJob(overrides: Partial<BackgroundJobRow> = {}): BackgroundJobRow {
  return {
    id: 'job-1',
    type: 'story.scene.checkpoint.summary',
    status: 'queued',
    scope_type: 'session',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    file_id: null,
    progress: 0,
    user_status: 'Готовим сводку сцены',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: timestamp,
    attempts: 0,
    max_attempts: 3,
    locked_by: null,
    locked_at: null,
    result_json: null,
    created_at: timestamp,
    updated_at: timestamp,
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}
