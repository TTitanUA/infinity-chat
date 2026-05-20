import type { IpcResponse } from '@shared/ipc';
import type { StatusDotTone } from '@shared/ui';

type BackgroundJob = IpcResponse<'jobs:listActive'>[number];

const statusRank: Record<BackgroundJob['status'], number> = {
  running: 0,
  queued: 1,
  failed: 2,
  cancelled: 3,
  succeeded: 4,
};

export function formatJobProgress(job: BackgroundJob): string {
  return `${Math.round(job.progress * 100)}%`;
}

export function getJobStatusTone(status: BackgroundJob['status']): StatusDotTone {
  if (status === 'failed') {
    return 'danger';
  }

  if (status === 'queued') {
    return 'warning';
  }

  return status === 'running' ? 'info' : 'success';
}

export function sortBackgroundJobs(jobs: readonly BackgroundJob[]): BackgroundJob[] {
  return [...jobs].sort((left, right) => {
    const rankDelta = statusRank[left.status] - statusRank[right.status];

    if (rankDelta !== 0) {
      return rankDelta;
    }

    return Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
  });
}
