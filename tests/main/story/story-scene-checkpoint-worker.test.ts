// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import {
  claimAndRunStorySceneCheckpointJob,
  type StorySceneCheckpointWorkerDependencies,
} from '@main/story/story-scene-checkpoint-worker';
import { storySceneCheckpointJobType } from '@main/services/story-scene-checkpoints-service';
import { createPostgresTestDb } from '../db/postgres-test-db';

async function createWorkerFixture() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);
  const repositories = createRepositories(db);
  const jobQueue = createPostgresJobQueue(db, { workerId: 'story-scene-checkpoint-worker-test' });

  return {
    db,
    fixture,
    repositories,
    jobQueue,
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

async function createSceneRange(
  repositories: Awaited<ReturnType<typeof createWorkerFixture>>['repositories'],
) {
  const project = await repositories.projects.createProject({
    title: 'Story',
    type: 'interactive-story',
    tags: [],
  });
  const session = await repositories.sessions.createSession({
    projectId: project.id,
    title: 'Scene',
  });
  const user1 = await repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'user',
    content:
      'Артем смотрит в окно.\n(Я: SECRET_PLAYER_SELF_FOR_WORKER)\n(OOC: SECRET_DIRECTOR_FOR_WORKER)',
  });
  await repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'assistant',
    content: 'Алина замечает его раздражение.',
  });
  await repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'user',
    content: 'Артем отвечает резко.',
  });
  const assistant2 = await repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'assistant',
    content: 'Алина пытается говорить мягче.',
  });

  return { assistant2, project, session, user1 };
}

describe('story scene checkpoint worker', () => {
  it('creates a range summary from a queued checkpoint job', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();
    const summarizer = {
      summarize: vi.fn(async () => ({
        content: 'Артем раздражен дорогой, а Алина старается удержать разговор спокойным.',
      })),
    };

    try {
      const { assistant2, project, session, user1 } = await createSceneRange(repositories);
      await jobQueue.enqueue({
        type: storySceneCheckpointJobType,
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Готовим сводку сцены',
        details: {
          projectId: project.id,
          sessionId: session.id,
          rangeStartMessageId: user1.id,
          rangeEndMessageId: assistant2.id,
          turnStart: 1,
          turnEnd: 2,
          source: 'background',
        },
      });

      const result = await claimAndRunStorySceneCheckpointJob({
        repositories,
        jobQueue,
        summarizer,
      } as StorySceneCheckpointWorkerDependencies);
      const checkpoints = await repositories.summaries.listStorySceneCheckpoints({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(result).toMatchObject({
        status: 'created',
        messageCount: 4,
        rangeStartMessageId: user1.id,
        rangeEndMessageId: assistant2.id,
      });
      expect(summarizer.summarize).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.id,
          sessionId: session.id,
          messages: expect.arrayContaining([
            expect.objectContaining({ id: user1.id }),
            expect.objectContaining({ id: assistant2.id }),
          ]),
        }),
      );
      expect(JSON.stringify(summarizer.summarize.mock.calls[0]?.[0].messages)).not.toContain(
        'SECRET_PLAYER_SELF_FOR_WORKER',
      );
      expect(JSON.stringify(summarizer.summarize.mock.calls[0]?.[0].messages)).not.toContain(
        'SECRET_DIRECTOR_FOR_WORKER',
      );
      expect(checkpoints).toHaveLength(1);
      expect(checkpoints[0]).toMatchObject({
        content: 'Артем раздражен дорогой, а Алина старается удержать разговор спокойным.',
        range_start_message_id: user1.id,
        range_end_message_id: assistant2.id,
        metadata_json: expect.objectContaining({
          domain: 'story-scene-checkpoint',
          reviewStatus: 'pending',
          source: 'background',
          turnStart: 1,
          turnEnd: 2,
        }),
      });
    } finally {
      await cleanup();
    }
  });

  it('skips a queued checkpoint job when the range already has a checkpoint', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();
    const summarizer = {
      summarize: vi.fn(async () => ({
        content: 'Не должно сохраниться.',
      })),
    };

    try {
      const { assistant2, project, session, user1 } = await createSceneRange(repositories);
      await repositories.summaries.createSummary({
        projectId: project.id,
        sessionId: session.id,
        kind: 'range',
        content: 'Уже существующая сводка.',
        rangeStartMessageId: user1.id,
        rangeEndMessageId: assistant2.id,
        metadata: {
          domain: 'story-scene-checkpoint',
          formatVersion: 1,
          reviewStatus: 'approved',
          editedByUser: false,
          excludedFromCompletion: false,
        },
      });
      await jobQueue.enqueue({
        type: storySceneCheckpointJobType,
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Готовим сводку сцены',
        details: {
          rangeStartMessageId: user1.id,
          rangeEndMessageId: assistant2.id,
        },
      });

      const result = await claimAndRunStorySceneCheckpointJob({
        repositories,
        jobQueue,
        summarizer,
      } as StorySceneCheckpointWorkerDependencies);
      const checkpoints = await repositories.summaries.listStorySceneCheckpoints({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(result).toMatchObject({ status: 'skipped', reason: 'duplicate' });
      expect(summarizer.summarize).not.toHaveBeenCalled();
      expect(checkpoints).toHaveLength(1);
      expect(checkpoints[0]?.content).toBe('Уже существующая сводка.');
    } finally {
      await cleanup();
    }
  });
});
