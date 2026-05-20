import type { JSX } from 'react';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListChecks, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import { IconButton, ModalSurface, StatusChip } from '@shared/ui';
import { formatJobProgress, getJobStatusTone, sortBackgroundJobs } from './background-jobs-model';
import { jobsQueryKeys } from './jobs-query-keys';
import styles from './BackgroundJobsOverlay.module.css';

type BackgroundJob = IpcResponse<'jobs:listActive'>[number];

type BackgroundJobsOverlayProps = {
  readonly onClose: () => void;
};

export function BackgroundJobsOverlay({ onClose }: BackgroundJobsOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const jobsQuery = useQuery({
    queryKey: jobsQueryKeys.active(),
    queryFn: () => window.infinity.jobs.listActive(),
    refetchInterval: 1500,
  });
  const jobs = useMemo(() => sortBackgroundJobs(jobsQuery.data ?? []), [jobsQuery.data]);

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="jobs-title"
        role="dialog"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h2 id="jobs-title">{t('jobs.title')}</h2>
            <span>{t('jobs.description')}</span>
          </div>
          <IconButton label={t('jobs.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
        <JobList isError={jobsQuery.isError} isLoading={jobsQuery.isLoading} jobs={jobs} />
      </ModalSurface>
    </div>
  );
}

function JobList({
  isError,
  isLoading,
  jobs,
}: {
  readonly isError: boolean;
  readonly isLoading: boolean;
  readonly jobs: readonly BackgroundJob[];
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('jobs.loading')}</p>;
  }

  if (isError) {
    return (
      <div className={styles.quietState}>
        <StatusChip dotLabel={t('jobs.loadError')} tone="warning">
          {t('jobs.loadError')}
        </StatusChip>
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <div className={styles.emptyState}>
        <ListChecks size={18} aria-hidden="true" />
        <p>{t('jobs.empty')}</p>
      </div>
    );
  }

  return (
    <ol className={styles.list}>
      {jobs.map((job) => (
        <li className={styles.row} key={job.id}>
          <div className={styles.identity}>
            <strong>{job.userStatus}</strong>
            <span>{job.type}</span>
          </div>
          <StatusChip dotLabel={job.status} tone={getJobStatusTone(job.status)}>
            {formatJobProgress(job)}
          </StatusChip>
        </li>
      ))}
    </ol>
  );
}
