import { describe, expect, it } from 'vitest';
import { formatJobProgress, getJobStatusTone, sortBackgroundJobs } from '@features/jobs';
import type { IpcResponse } from '@shared/ipc';

type BackgroundJob = IpcResponse<'jobs:listActive'>[number];

function job(overrides: Partial<BackgroundJob> = {}): BackgroundJob {
  return {
    createdAt: '2026-05-20T10:00:00.000Z',
    details: {},
    error: null,
    fileId: null,
    finishedAt: null,
    id: 'job-1',
    progress: 0.5,
    projectId: null,
    scopeType: 'app',
    sessionId: null,
    startedAt: '2026-05-20T10:00:00.000Z',
    status: 'running',
    type: 'file.ingest',
    updatedAt: '2026-05-20T10:00:00.000Z',
    userStatus: 'Индексируем файл',
    ...overrides,
  };
}

describe('background jobs model', () => {
  it('formats progress as rounded percent', () => {
    expect(formatJobProgress(job({ progress: 0.426 }))).toBe('43%');
  });

  it('maps job statuses to calm tones', () => {
    expect(getJobStatusTone('running')).toBe('info');
    expect(getJobStatusTone('queued')).toBe('warning');
    expect(getJobStatusTone('failed')).toBe('danger');
    expect(getJobStatusTone('succeeded')).toBe('success');
  });

  it('sorts running jobs first and then by latest update', () => {
    const jobs = [
      job({ id: 'queued', status: 'queued', updatedAt: '2026-05-20T10:03:00.000Z' }),
      job({ id: 'running-old', status: 'running', updatedAt: '2026-05-20T10:01:00.000Z' }),
      job({ id: 'running-new', status: 'running', updatedAt: '2026-05-20T10:02:00.000Z' }),
    ];

    expect(sortBackgroundJobs(jobs).map((item) => item.id)).toEqual([
      'running-new',
      'running-old',
      'queued',
    ]);
  });
});
