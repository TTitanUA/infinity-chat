// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { claimAndRunFileIngestionJob } from '@main/files/file-ingestion-worker';
import type { BackgroundJobRow } from '@main/db/schema';

function createMalformedJob(): BackgroundJobRow {
  return {
    id: 'job-1',
    type: 'file.ingest',
    status: 'running',
    scope_type: 'file',
    project_id: 'project-1',
    session_id: 'session-1',
    file_id: null,
    progress: 0,
    user_status: 'Running',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: '2026-05-19T00:00:00.000Z',
    attempts: 1,
    max_attempts: 3,
    locked_by: 'worker-1',
    locked_at: '2026-05-19T00:00:00.000Z',
    result_json: null,
    created_at: '2026-05-19T00:00:00.000Z',
    updated_at: '2026-05-19T00:00:00.000Z',
    started_at: '2026-05-19T00:00:00.000Z',
    finished_at: null,
  };
}

describe('file ingestion worker', () => {
  it('fails malformed claimed file jobs that are missing file_id', async () => {
    const jobQueue = {
      claimNext: vi.fn(async () => createMalformedJob()),
      fail: vi.fn(),
    };

    const result = await claimAndRunFileIngestionJob({
      repositories: {} as never,
      jobQueue: jobQueue as never,
      fileVault: {} as never,
      semanticIndex: {} as never,
      embeddingRuntime: {} as never,
    });

    expect(result).toBeNull();
    expect(jobQueue.fail).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ message: expect.stringContaining('file_id') }),
    );
  });
});
