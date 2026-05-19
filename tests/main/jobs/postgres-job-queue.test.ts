// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { createPostgresTestDb } from '../db/postgres-test-db';

describe('PostgresJobQueue', () => {
  async function createQueueFixture() {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);
    await runPostgresMigrations(fixture.pool, postgresMigrations);

    return {
      db,
      fixture,
      workerA: createPostgresJobQueue(db, { workerId: 'worker-a' }),
      workerB: createPostgresJobQueue(db, { workerId: 'worker-b' }),
      cleanup: async () => {
        await db.destroy();
        await fixture.cleanup();
      },
    };
  }

  async function enqueueAndClaim(
    queue: ReturnType<typeof createPostgresJobQueue>,
    input: Parameters<ReturnType<typeof createPostgresJobQueue>['enqueue']>[0] = {
      type: 'file.ingest',
      scopeType: 'app',
      userStatus: 'Ожидает обработки',
    },
  ) {
    const job = await queue.enqueue(input);
    const claimed = await queue.claimNext([input.type]);

    expect(claimed?.id).toBe(job.id);

    return job;
  }

  it('claims one queued job once and records merged progress and result', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const queue = createPostgresJobQueue(db, { workerId: 'worker-a' });

      const job = await queue.enqueue({
        type: 'file.ingest',
        scopeType: 'app',
        userStatus: 'Готовим файл',
        details: { fileId: 'file-1', phase: 'queued' },
      });
      const claimed = await queue.claimNext(['file.ingest']);
      const secondClaim = await queue.claimNext(['file.ingest']);

      expect(claimed).toEqual(
        expect.objectContaining({
          id: job.id,
          status: 'running',
          attempts: 1,
          locked_by: 'worker-a',
        }),
      );
      expect(claimed?.locked_at).not.toBeNull();
      expect(claimed?.started_at).not.toBeNull();
      expect(secondClaim).toBeNull();

      const progressed = await queue.updateProgress(job.id, {
        progress: 1.5,
        userStatus: 'Индексируем локально',
        detailsPatch: { phase: 'embedding', chunkCount: 3 },
      });
      expect(progressed).toEqual(
        expect.objectContaining({
          progress: 1,
          user_status: 'Индексируем локально',
          details_json: { fileId: 'file-1', phase: 'embedding', chunkCount: 3 },
        }),
      );

      await queue.complete(job.id, { indexed: true });

      const completed = await queue.getJob(job.id);
      expect(completed).toEqual(
        expect.objectContaining({
          status: 'succeeded',
          progress: 1,
          result_json: { indexed: true },
          locked_by: null,
          locked_at: null,
        }),
      );
      expect(completed?.finished_at).not.toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('does not claim the same job twice under concurrent workers', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const workerA = createPostgresJobQueue(db, { workerId: 'worker-a' });
      const workerB = createPostgresJobQueue(db, { workerId: 'worker-b' });
      const job = await workerA.enqueue({
        type: 'file.ingest',
        scopeType: 'app',
        userStatus: 'Ожидает обработки',
      });

      const claims = await Promise.all([
        workerA.claimNext(['file.ingest']),
        workerB.claimNext(['file.ingest']),
      ]);
      const claimedJobs = claims.filter((claimed) => claimed !== null);

      expect(claimedJobs).toHaveLength(1);
      expect(claimedJobs[0]?.id).toBe(job.id);
      expect(await workerA.claimNext(['file.ingest'])).toBeNull();
      expect(await workerB.claimNext(['file.ingest'])).toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('records terminal failures when max attempts are exhausted', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const queue = createPostgresJobQueue(db, { workerId: 'worker-a' });
      const job = await queue.enqueue({
        type: 'file.ingest',
        scopeType: 'app',
        userStatus: 'Ожидает обработки',
        maxAttempts: 1,
      });

      await queue.claimNext(['file.ingest']);
      const failed = await queue.fail(job.id, new Error('parser crashed'));

      expect(failed).toEqual(
        expect.objectContaining({
          status: 'failed',
          error_json: {
            message: 'parser crashed',
            name: 'Error',
          },
          locked_by: null,
          locked_at: null,
        }),
      );
      expect(failed.finished_at).not.toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects progress, completion and failure updates from a foreign worker', async () => {
    const { cleanup, workerA, workerB } = await createQueueFixture();

    try {
      const progressJob = await enqueueAndClaim(workerA);
      await expect(
        workerB.updateProgress(progressJob.id, {
          progress: 0.5,
          detailsPatch: { phase: 'foreign-progress' },
        }),
      ).rejects.toThrow('Job is not running for this worker.');

      const completeJob = await enqueueAndClaim(workerA);
      await expect(workerB.complete(completeJob.id, { indexed: true })).rejects.toThrow(
        'Job is not running for this worker.',
      );

      const failJob = await enqueueAndClaim(workerA);
      await expect(workerB.fail(failJob.id, new Error('foreign failure'))).rejects.toThrow(
        'Job is not running for this worker.',
      );

      await expect(workerA.getJob(progressJob.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'running',
          progress: 0,
          details_json: {},
          locked_by: 'worker-a',
        }),
      );
      await expect(workerA.getJob(completeJob.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'running',
          result_json: null,
          locked_by: 'worker-a',
        }),
      );
      await expect(workerA.getJob(failJob.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'running',
          error_json: null,
          locked_by: 'worker-a',
        }),
      );
    } finally {
      await cleanup();
    }
  });

  it('does not requeue or mutate terminal jobs through fail', async () => {
    const { cleanup, workerA } = await createQueueFixture();

    try {
      const job = await enqueueAndClaim(workerA);
      await workerA.updateJob(job.id, {
        status: 'cancelled',
        progress: 0.25,
        userStatus: 'Отменено пользователем',
      });

      await expect(workerA.fail(job.id, new Error('late worker failure'))).rejects.toThrow(
        'Job is not running for this worker.',
      );

      await expect(workerA.getJob(job.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'cancelled',
          progress: 0.25,
          user_status: 'Отменено пользователем',
          error_json: null,
          locked_by: null,
          locked_at: null,
        }),
      );
    } finally {
      await cleanup();
    }
  });

  it('does not transition terminal jobs back to active through updateJob', async () => {
    const { cleanup, workerA } = await createQueueFixture();

    try {
      const job = await enqueueAndClaim(workerA, {
        type: 'file.ingest',
        scopeType: 'app',
        userStatus: 'Ожидает обработки',
        maxAttempts: 1,
      });
      await workerA.fail(job.id, new Error('terminal failure'));

      await expect(
        workerA.updateJob(job.id, {
          status: 'running',
          progress: 0.5,
          userStatus: 'Should not run',
        }),
      ).rejects.toThrow('Cannot transition a terminal background job back to an active status.');

      await expect(workerA.getJob(job.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'failed',
          progress: 0,
          user_status: 'Ожидает обработки',
        }),
      );
    } finally {
      await cleanup();
    }
  });

  it('rejects details patches when the stored details value is not an object', async () => {
    const { cleanup, workerA } = await createQueueFixture();

    try {
      const job = await enqueueAndClaim(workerA, {
        type: 'file.ingest',
        scopeType: 'app',
        userStatus: 'Ожидает обработки',
        details: ['not-an-object'],
      });

      await expect(
        workerA.updateProgress(job.id, {
          progress: 0.5,
          detailsPatch: { phase: 'embedding' },
        }),
      ).rejects.toThrow('Job details must be a JSON object before patching.');

      await expect(workerA.getJob(job.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'running',
          progress: 0,
          details_json: ['not-an-object'],
        }),
      );
    } finally {
      await cleanup();
    }
  });
});
