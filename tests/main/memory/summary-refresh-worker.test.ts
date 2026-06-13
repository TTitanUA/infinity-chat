// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { BackgroundJobRow, MessageRow, SummaryRow } from '@main/db/schema';
import {
  claimAndRunSummaryRefreshJob,
  type SummaryRefreshSummarizer,
  type SummaryRefreshWorkerDependencies,
} from '@main/memory/summary-refresh-worker';
import { createPostgresTestDb } from '../db/postgres-test-db';

const now = '2026-05-20T10:00:00.000Z';

async function createPostgresWorkerFixture() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);
  const repositories = createRepositories(db);
  const jobQueue = createPostgresJobQueue(db, { workerId: 'summary-refresh-worker-test' });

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

function backgroundJob(overrides: Partial<BackgroundJobRow> = {}): BackgroundJobRow {
  return {
    id: 'job-1',
    type: 'summary.refresh',
    status: 'running',
    scope_type: 'session',
    project_id: 'project-1',
    session_id: 'session-1',
    file_id: null,
    progress: 0,
    user_status: 'Обновляем summary сессии',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: now,
    attempts: 1,
    max_attempts: 1,
    locked_by: 'summary-refresh-worker-test',
    locked_at: now,
    result_json: null,
    created_at: now,
    updated_at: now,
    started_at: now,
    finished_at: null,
    ...overrides,
  };
}

function message(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: overrides.id ?? 'message-1',
    project_id: overrides.project_id ?? 'project-1',
    session_id: overrides.session_id ?? 'session-1',
    order_index: overrides.order_index ?? 0,
    role: overrides.role ?? 'user',
    status: overrides.status ?? 'complete',
    content: overrides.content ?? '',
    metadata_json: overrides.metadata_json ?? {},
    token_count: overrides.token_count ?? null,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

function summary(overrides: Partial<SummaryRow>): SummaryRow {
  return {
    id: overrides.id ?? 'summary-1',
    project_id: overrides.project_id ?? 'project-1',
    session_id: overrides.session_id ?? 'session-1',
    kind: overrides.kind ?? 'session',
    status: overrides.status ?? 'active',
    content: overrides.content ?? '',
    range_start_message_id: overrides.range_start_message_id ?? null,
    range_end_message_id: overrides.range_end_message_id ?? null,
    metadata_json: overrides.metadata_json ?? {},
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

function createWorkerHarness(options: {
  readonly job?: BackgroundJobRow | null;
  readonly messages?: readonly MessageRow[];
  readonly persistedSummary?: SummaryRow;
}) {
  const storedSummaries: SummaryRow[] = options.persistedSummary ? [options.persistedSummary] : [];
  const events: unknown[] = [];
  const completedJobs = new Map<string, unknown>();

  const jobQueue = {
    claimNext: vi.fn(async () => options.job ?? backgroundJob()),
    updateProgress: vi.fn(async (jobId: string) => backgroundJob({ id: jobId })),
    complete: vi.fn(async (jobId: string, result: unknown) => {
      completedJobs.set(jobId, result);
      return backgroundJob({
        id: jobId,
        status: 'succeeded',
        progress: 1,
        result_json: result as BackgroundJobRow['result_json'],
      });
    }),
    fail: vi.fn(async (jobId: string, error: unknown) =>
      backgroundJob({
        id: jobId,
        status: 'failed',
        error_json:
          error instanceof Error
            ? { message: error.message, name: error.name }
            : (error as BackgroundJobRow['error_json']),
      }),
    ),
  };

  const repositories = {
    messages: {
      listCompletedMessagesBeforeRecentWindow: vi.fn(async () => [...(options.messages ?? [])]),
    },
    summaries: {
      replaceActiveSessionSummary: vi.fn(
        async (input: {
          readonly projectId: string;
          readonly sessionId: string;
          readonly content: string;
          readonly rangeStartMessageId?: string | null;
          readonly rangeEndMessageId?: string | null;
          readonly metadata?: unknown;
        }) => {
          for (const row of storedSummaries) {
            if (
              row.project_id === input.projectId &&
              row.session_id === input.sessionId &&
              row.kind === 'session' &&
              row.status === 'active'
            ) {
              (row as { status: SummaryRow['status'] }).status = 'stale';
            }
          }

          const row = summary({
            id: `summary-${storedSummaries.length + 1}`,
            project_id: input.projectId,
            session_id: input.sessionId,
            content: input.content,
            range_start_message_id: input.rangeStartMessageId ?? null,
            range_end_message_id: input.rangeEndMessageId ?? null,
            metadata_json: input.metadata as SummaryRow['metadata_json'],
          });
          storedSummaries.push(row);

          return row;
        },
      ),
      getActiveSessionSummary: vi.fn(
        async (sessionId: string) =>
          storedSummaries.find(
            (row) =>
              row.session_id === sessionId && row.kind === 'session' && row.status === 'active',
          ) ?? null,
      ),
      listProjectSummaries: vi.fn(async (projectId: string) =>
        storedSummaries.filter((row) => row.project_id === projectId),
      ),
    },
    memory: {
      addMemoryEvent: vi.fn(async (event: unknown) => {
        events.push(event);
        return event;
      }),
      listEvents: vi.fn(async () => events),
    },
  };

  return {
    completedJobs,
    events,
    jobQueue,
    repositories,
    dependencies: {
      jobQueue: jobQueue as unknown as SummaryRefreshWorkerDependencies['jobQueue'],
      repositories: repositories as unknown as SummaryRefreshWorkerDependencies['repositories'],
    },
  };
}

describe('summary refresh worker', () => {
  it('runs a queued summary refresh job against Postgres repositories', async () => {
    const { cleanup, jobQueue, repositories } = await createPostgresWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Postgres Summary Worker Project',
        type: 'chat',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Summary Session',
      });
      const olderUser = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Older user fact',
      });
      const olderAssistant = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Older assistant answer',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'system',
        content: 'System message should not be summarized',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        status: 'streaming',
        content: 'Streaming draft should not be summarized',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Recent user message',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Recent assistant answer',
      });
      const previousSummary = await repositories.summaries.createSummary({
        projectId: project.id,
        sessionId: session.id,
        kind: 'session',
        content: 'Previous active summary.',
      });
      const job = await jobQueue.enqueue({
        type: 'summary.refresh',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Обновляем summary сессии',
        details: { recentWindow: 2, limit: 20 },
      });

      const result = await claimAndRunSummaryRefreshJob({ repositories, jobQueue });
      const completed = await jobQueue.getJob(job.id);
      const activeSummary = await repositories.summaries.getActiveSessionSummary(session.id);
      const summaries = await repositories.summaries.listProjectSummaries(project.id);
      const events = await repositories.memory.listEvents({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(result).toEqual({
        status: 'refreshed',
        summaryId: activeSummary?.id,
        messageCount: 2,
        rangeStartMessageId: olderUser.id,
        rangeEndMessageId: olderAssistant.id,
      });
      expect(activeSummary?.content).toContain('Older user fact');
      expect(activeSummary?.content).toContain('Older assistant answer');
      expect(activeSummary?.content).not.toContain('Recent user message');
      expect(summaries.filter((row) => row.status === 'active')).toHaveLength(1);
      expect(summaries.find((row) => row.id === previousSummary.id)?.status).toBe('stale');
      expect(completed).toMatchObject({
        status: 'succeeded',
        progress: 1,
        result_json: result,
      });
      expect(events).toEqual([
        expect.objectContaining({
          event_type: 'summary.refreshed',
          memory_item_id: null,
          project_id: project.id,
          session_id: session.id,
          payload_json: result,
        }),
      ]);
      expect(JSON.stringify(completed?.result_json)).not.toContain('Older user fact');
    } finally {
      await cleanup();
    }
  });

  it('creates an active session summary from older messages and records a refreshed event', async () => {
    const olderMessages = [
      message({ id: 'older-user', order_index: 0, role: 'user', content: 'Older user fact' }),
      message({
        id: 'older-assistant',
        order_index: 1,
        role: 'assistant',
        content: 'Older assistant answer',
      }),
    ];
    const { dependencies, events, jobQueue, repositories } = createWorkerHarness({
      job: backgroundJob({ details_json: { recentWindow: 2, limit: 20 } }),
      messages: olderMessages,
      persistedSummary: summary({ id: 'previous-summary', content: 'Previous active summary.' }),
    });

    const result = await claimAndRunSummaryRefreshJob(dependencies);
    const activeSummary = await repositories.summaries.getActiveSessionSummary('session-1');
    const summaries = await repositories.summaries.listProjectSummaries('project-1');
    const completed = jobQueue.complete.mock.calls[0]?.[1];

    expect(result).toMatchObject({
      status: 'refreshed',
      messageCount: 2,
      summaryId: expect.any(String),
    });
    expect(activeSummary?.content).toContain('Older user fact');
    expect(activeSummary?.content).toContain('Older assistant answer');
    expect(activeSummary?.content).not.toContain('Recent user message');
    expect(jobQueue.complete).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ status: 'refreshed', messageCount: 2 }),
    );
    expect(completed).toMatchObject({
      status: 'refreshed',
      messageCount: 2,
    });
    expect(summaries.filter((row) => row.status === 'active')).toHaveLength(1);
    expect(summaries.find((row) => row.id === 'previous-summary')?.status).toBe('stale');
    expect(events).toEqual([
      expect.objectContaining({
        eventType: 'summary.refreshed',
        memoryItemId: null,
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ]);
    expect(JSON.stringify(completed)).not.toContain('Older user fact');
  });

  it('skips jobs with no older completed messages without creating an empty summary', async () => {
    const { dependencies, events, jobQueue, repositories } = createWorkerHarness({
      messages: [],
    });

    const result = await claimAndRunSummaryRefreshJob(dependencies);
    const activeSummary = await repositories.summaries.getActiveSessionSummary('session-1');

    expect(result).toEqual({
      status: 'skipped',
      messageCount: 0,
      summaryId: null,
      rangeStartMessageId: null,
      rangeEndMessageId: null,
    });
    expect(activeSummary).toBeNull();
    expect(repositories.summaries.replaceActiveSessionSummary).not.toHaveBeenCalled();
    expect(jobQueue.complete).toHaveBeenCalledWith('job-1', result);
    expect(events).toEqual([
      expect.objectContaining({
        eventType: 'summary.refresh.skipped',
        memoryItemId: null,
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ]);
  });

  it('fails malformed jobs without project or session scope with a useful error', async () => {
    const { dependencies, jobQueue } = createWorkerHarness({
      job: backgroundJob({ project_id: null }),
    });

    const result = await claimAndRunSummaryRefreshJob(dependencies);

    expect(result).toBeNull();
    expect(jobQueue.fail).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({
        message: 'Summary refresh job requires project and session scope.',
      }),
    );
  });

  it('persists injected summarizer content and calls it with chronological older messages', async () => {
    const olderMessages = [
      message({ id: 'older-user', order_index: 0, role: 'user', content: 'Older user fact' }),
      message({
        id: 'older-assistant',
        order_index: 1,
        role: 'assistant',
        content: 'Older assistant answer',
      }),
    ];
    const summarizer: SummaryRefreshSummarizer = {
      summarize: vi.fn(async () => ({
        content: 'Injected summary content.',
        metadata: { source: 'test-summarizer' },
      })),
    };
    const { dependencies, repositories } = createWorkerHarness({
      messages: olderMessages,
    });

    await claimAndRunSummaryRefreshJob({ ...dependencies, summarizer });
    const activeSummary = await repositories.summaries.getActiveSessionSummary('session-1');

    expect(summarizer.summarize).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      messages: olderMessages,
    });
    expect(activeSummary?.content).toBe('Injected summary content.');
    expect(activeSummary?.metadata_json).toMatchObject({ source: 'test-summarizer' });
  });
});
