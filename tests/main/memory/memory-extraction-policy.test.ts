// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { BackgroundJobRow } from '@main/db/schema';
import { createMemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';

const now = new Date('2026-05-22T10:00:00.000Z');

function job(overrides: Partial<BackgroundJobRow>): BackgroundJobRow {
  return {
    id: 'job-existing',
    type: 'memory.extract',
    status: 'queued',
    scope_type: 'session',
    project_id: 'project-1',
    session_id: 'session-1',
    file_id: null,
    progress: 0,
    user_status: 'Ищем кандидаты памяти',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: now,
    attempts: 0,
    max_attempts: 3,
    locked_by: null,
    locked_at: null,
    result_json: null,
    created_at: now,
    updated_at: now,
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}

function createPolicyTestContext(activeJobs: readonly BackgroundJobRow[] = []) {
  const enqueuedJob = job({
    id: 'job-enqueued',
    status: 'queued',
    priority: -10,
    run_after: new Date(now.getTime() + 3000),
  });
  const enqueue = vi.fn().mockResolvedValue(enqueuedJob);
  const listActive = vi.fn().mockResolvedValue(activeJobs);
  const record = vi.fn().mockResolvedValue(null);
  const policy = createMemoryExtractionPolicy({
    jobQueue: { enqueue, listActive },
    journal: { record },
    now: () => now,
  });

  return { enqueue, listActive, policy, record };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return { promise, resolve };
}

const completionInput = {
  projectId: 'project-1',
  sessionId: 'session-1',
  runId: 'run-1',
  userMessageId: 'user-1',
  assistantMessageId: 'assistant-1',
  memoryEnabled: true,
} as const;

describe('memory extraction policy', () => {
  it('skips enqueue when memory is disabled', async () => {
    const { enqueue, listActive, policy, record } = createPolicyTestContext();

    const result = await policy.afterAssistantCompletion({
      ...completionInput,
      memoryEnabled: false,
    });

    expect(result).toEqual({ status: 'skipped', reason: 'memory-disabled' });
    expect(enqueue).not.toHaveBeenCalled();
    expect(listActive).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'debug',
        source: 'job',
        area: 'memory',
        event: 'memory.extraction_policy.evaluated',
        projectId: 'project-1',
        sessionId: 'session-1',
        runId: 'run-1',
        details: {
          projectId: 'project-1',
          sessionId: 'session-1',
          runId: 'run-1',
          status: 'skipped',
          reason: 'memory-disabled',
        },
      }),
    );
  });

  it('skips enqueue when a queued memory extraction exists for the same project and session', async () => {
    const { enqueue, policy, record } = createPolicyTestContext([
      job({ id: 'job-existing', project_id: 'project-1', session_id: 'session-1' }),
    ]);

    const result = await policy.afterAssistantCompletion(completionInput);

    expect(result).toEqual({ status: 'skipped', reason: 'already-queued' });
    expect(enqueue).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'debug',
        source: 'job',
        area: 'memory',
        event: 'memory.extraction_policy.evaluated',
        projectId: 'project-1',
        sessionId: 'session-1',
        runId: 'run-1',
        jobId: 'job-existing',
        details: {
          projectId: 'project-1',
          sessionId: 'session-1',
          runId: 'run-1',
          status: 'skipped',
          reason: 'already-queued',
          jobId: 'job-existing',
        },
      }),
    );
  });

  it('only lets queued matching memory extraction work block automatic enqueue', async () => {
    const { enqueue, policy } = createPolicyTestContext([
      job({ id: 'job-running', status: 'running' }),
      job({ id: 'job-other-session', session_id: 'session-2' }),
      job({ id: 'job-other-type', type: 'summary.refresh' }),
    ]);

    const result = await policy.afterAssistantCompletion(completionInput);

    expect(result).toEqual({ status: 'enqueued', jobId: 'job-enqueued' });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent automatic extraction decisions for the same project and session', async () => {
    const enqueuedJob = job({ id: 'job-concurrent' });
    const enqueueDeferred = deferred<BackgroundJobRow>();
    const enqueue = vi.fn().mockReturnValue(enqueueDeferred.promise);
    const listActive = vi.fn().mockResolvedValue([]);
    const record = vi.fn().mockResolvedValue(null);
    const policy = createMemoryExtractionPolicy({
      jobQueue: { enqueue, listActive },
      journal: { record },
      now: () => now,
    });

    const firstPromise = policy.afterAssistantCompletion(completionInput);
    const secondPromise = policy.afterAssistantCompletion(completionInput);
    await Promise.resolve();
    enqueueDeferred.resolve(enqueuedJob);
    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);

    expect(firstResult).toEqual({ status: 'enqueued', jobId: 'job-concurrent' });
    expect(secondResult).toEqual({ status: 'skipped', reason: 'already-queued' });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 'job-concurrent',
        details: expect.objectContaining({
          status: 'skipped',
          reason: 'already-queued',
          jobId: 'job-concurrent',
        }),
      }),
    );
  });

  it('preserves existing queued job id for concurrent skipped decisions', async () => {
    const listActiveDeferred = deferred<readonly BackgroundJobRow[]>();
    const enqueue = vi.fn().mockResolvedValue(job({ id: 'job-unexpected' }));
    const listActive = vi.fn().mockReturnValue(listActiveDeferred.promise);
    const record = vi.fn().mockResolvedValue(null);
    const policy = createMemoryExtractionPolicy({
      jobQueue: { enqueue, listActive },
      journal: { record },
      now: () => now,
    });

    const firstPromise = policy.afterAssistantCompletion(completionInput);
    const secondPromise = policy.afterAssistantCompletion(completionInput);
    await Promise.resolve();
    listActiveDeferred.resolve([job({ id: 'job-existing' })]);
    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);

    expect(firstResult).toEqual({ status: 'skipped', reason: 'already-queued' });
    expect(secondResult).toEqual({ status: 'skipped', reason: 'already-queued' });
    expect(enqueue).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        jobId: 'job-existing',
        details: expect.objectContaining({
          status: 'skipped',
          reason: 'already-queued',
          jobId: 'job-existing',
        }),
      }),
    );
  });

  it('enqueues a delayed automatic session extraction job when none is queued', async () => {
    const { enqueue, policy, record } = createPolicyTestContext();

    const result = await policy.afterAssistantCompletion(completionInput);

    expect(result).toEqual({ status: 'enqueued', jobId: 'job-enqueued' });
    expect(enqueue).toHaveBeenCalledWith({
      type: 'memory.extract',
      scopeType: 'session',
      projectId: 'project-1',
      sessionId: 'session-1',
      userStatus: 'Ищем кандидаты памяти',
      details: {
        trigger: 'automatic',
        source: 'chat-completion',
        runId: 'run-1',
        userMessageId: 'user-1',
        assistantMessageId: 'assistant-1',
        limit: 30,
      },
      priority: -10,
      runAfter: new Date('2026-05-22T10:00:03.000Z'),
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'debug',
        source: 'job',
        area: 'memory',
        event: 'memory.extraction_policy.evaluated',
        projectId: 'project-1',
        sessionId: 'session-1',
        runId: 'run-1',
        details: {
          projectId: 'project-1',
          sessionId: 'session-1',
          runId: 'run-1',
          status: 'enqueued',
          jobId: 'job-enqueued',
        },
      }),
    );
  });

  it('does not let an old queued story extraction block a regenerated assistant turn', async () => {
    const { enqueue, policy } = createPolicyTestContext([
      job({
        id: 'job-old-story-turn',
        project_id: 'project-1',
        session_id: 'session-1',
        details_json: {
          source: 'story-narrator-turn',
          assistantMessageId: 'assistant-old',
        },
      }),
    ]);

    const result = await policy.afterAssistantCompletion({
      ...completionInput,
      assistantMessageId: 'assistant-new',
      candidateScopeType: 'session',
      source: 'story-narrator-turn',
    });

    expect(result).toEqual({ status: 'enqueued', jobId: 'job-enqueued' });
    expect(enqueue).toHaveBeenCalledWith({
      type: 'memory.extract',
      scopeType: 'session',
      projectId: 'project-1',
      sessionId: 'session-1',
      userStatus: 'Ищем кандидаты памяти',
      details: {
        trigger: 'automatic',
        source: 'story-narrator-turn',
        runId: 'run-1',
        userMessageId: 'user-1',
        assistantMessageId: 'assistant-new',
        limit: 30,
        candidateScopeType: 'session',
      },
      priority: -10,
      runAfter: new Date('2026-05-22T10:00:03.000Z'),
    });
  });

  it('skips story extraction enqueue when the same assistant turn is already queued', async () => {
    const { enqueue, policy, record } = createPolicyTestContext([
      job({
        id: 'job-same-story-turn',
        project_id: 'project-1',
        session_id: 'session-1',
        details_json: {
          source: 'story-narrator-turn',
          assistantMessageId: 'assistant-1',
        },
      }),
    ]);

    const result = await policy.afterAssistantCompletion({
      ...completionInput,
      candidateScopeType: 'session',
      source: 'story-narrator-turn',
    });

    expect(result).toEqual({ status: 'skipped', reason: 'already-queued' });
    expect(enqueue).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 'job-same-story-turn',
        details: expect.objectContaining({
          status: 'skipped',
          reason: 'already-queued',
          jobId: 'job-same-story-turn',
        }),
      }),
    );
  });

  it('records only safe ids and decision fields in debug journal details', async () => {
    const { policy, record } = createPolicyTestContext();

    await policy.afterAssistantCompletion(completionInput);

    const journalInput = record.mock.calls[0]?.[0];
    expect(journalInput).toBeDefined();
    expect(journalInput?.details).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      runId: 'run-1',
      status: 'enqueued',
      jobId: 'job-enqueued',
    });
    expect(journalInput).not.toHaveProperty('payload');
    expect(JSON.stringify(journalInput)).not.toContain('user-1');
    expect(JSON.stringify(journalInput)).not.toContain('assistant-1');
  });

  it('uses custom valid limit and debounce dependencies', async () => {
    const enqueuedJob = job({ id: 'job-custom' });
    const enqueue = vi.fn().mockResolvedValue(enqueuedJob);
    const policy = createMemoryExtractionPolicy({
      jobQueue: { enqueue, listActive: vi.fn().mockResolvedValue([]) },
      now: () => now,
      limit: 7,
      debounceMs: 0,
    });

    await policy.afterAssistantCompletion(completionInput);

    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ limit: 7 }),
        runAfter: now,
      }),
    );
  });

  it('falls back to default limit and debounce when dependencies are invalid', async () => {
    const enqueuedJob = job({ id: 'job-defaults' });
    const enqueue = vi.fn().mockResolvedValue(enqueuedJob);
    const policy = createMemoryExtractionPolicy({
      jobQueue: { enqueue, listActive: vi.fn().mockResolvedValue([]) },
      now: () => now,
      limit: Number.NaN,
      debounceMs: -1,
    });

    await policy.afterAssistantCompletion(completionInput);

    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ limit: 30 }),
        runAfter: new Date('2026-05-22T10:00:03.000Z'),
      }),
    );
  });

  it('swallows journal record failures and still returns the policy result', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      const enqueue = vi.fn().mockResolvedValue(job({ id: 'job-journal-failure' }));
      const policy = createMemoryExtractionPolicy({
        jobQueue: { enqueue, listActive: vi.fn().mockResolvedValue([]) },
        journal: { record: vi.fn().mockRejectedValue(new Error('journal unavailable')) },
        now: () => now,
      });

      const result = await policy.afterAssistantCompletion(completionInput);

      expect(result).toEqual({ status: 'enqueued', jobId: 'job-journal-failure' });
    } finally {
      warn.mockRestore();
    }
  });
});
