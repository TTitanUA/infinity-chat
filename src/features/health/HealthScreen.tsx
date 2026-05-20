import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { StatusChip } from '@shared/ui';
import styles from './HealthScreen.module.css';

type HealthState =
  | { readonly status: 'loading' }
  | {
      readonly status: 'ready';
      readonly health: IpcResponse<'health:get'>;
      readonly jobs: IpcResponse<'jobs:listActive'>;
    }
  | { readonly status: 'error'; readonly error: UserFacingError };

export type HealthScreenProps = {
  readonly onReady?: (() => void | (() => void)) | undefined;
};

export function HealthScreen({ onReady }: HealthScreenProps): JSX.Element {
  return (
    <div className={styles.screen}>
      <section className={styles.content} aria-labelledby="health-title">
        <HealthStatusContent onReady={onReady} showIntro />
      </section>
    </div>
  );
}

export function HealthStatusContent({
  onReady,
  showIntro = false,
}: HealthScreenProps & {
  readonly showIntro?: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const [state, setState] = useState<HealthState>({ status: 'loading' });

  useEffect(() => {
    let isMounted = true;

    async function loadHealth(): Promise<void> {
      try {
        const [health, jobs] = await Promise.all([
          window.infinity.health.get(),
          window.infinity.jobs.listActive(),
        ]);

        if (isMounted) {
          setState({ status: 'ready', health, jobs });
        }
      } catch (error) {
        if (isMounted) {
          setState({ status: 'error', error: toUserFacingError(error) });
        }
      }
    }

    void loadHealth();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (state.status !== 'ready' || !onReady) {
      return undefined;
    }

    const cleanup = onReady();

    return typeof cleanup === 'function' ? cleanup : undefined;
  }, [onReady, state.status]);

  return (
    <>
      {showIntro ? (
        <>
          <Activity size={32} aria-hidden="true" />
          <h1 id="health-title">{t('routes.health.title')}</h1>
          <p>{t('routes.health.description')}</p>
        </>
      ) : null}
      {state.status === 'loading' ? (
        <StatusChip dotLabel={t('routes.health.loading')} tone="info">
          {t('routes.health.loading')}
        </StatusChip>
      ) : null}
      {state.status === 'error' ? (
        <StatusChip dotLabel={state.error.message} tone="warning">
          {state.error.message}
        </StatusChip>
      ) : null}
      {state.status === 'ready' ? <HealthDetails healthState={state} /> : null}
      {state.status === 'ready' && onReady ? (
        <p className={styles.continueHint}>{t('routes.health.continueSoon')}</p>
      ) : null}
    </>
  );
}

type HealthDetailsProps = {
  readonly healthState: Extract<HealthState, { readonly status: 'ready' }>;
};

function HealthDetails({ healthState }: HealthDetailsProps): JSX.Element {
  const { t } = useTranslation();
  const { health, jobs } = healthState;
  const databaseHealthy = health.database.status === 'ok';
  const providersReady = health.providers.configured;
  const modelReady = health.models.chatConfigured;
  const embeddingsReady = health.embeddings.configured;
  const localServices = [
    { label: t('routes.health.services.postgres'), health: health.database },
    { label: t('routes.health.services.qdrant'), health: health.qdrant },
    { label: t('routes.health.services.fileVault'), health: health.fileVault },
  ] as const;

  return (
    <>
      <div className={styles.statusList}>
        {localServices.map((service) => (
          <StatusChip
            dotLabel={`${service.label}: ${service.health.status}`}
            key={service.label}
            tone={serviceHealthTone(service.health.status)}
          >
            {service.label}: {service.health.status}
          </StatusChip>
        ))}
        <StatusChip
          dotLabel={
            databaseHealthy
              ? t('routes.health.databaseActive')
              : t('routes.health.databaseUnavailable')
          }
          tone={databaseHealthy ? 'success' : 'danger'}
        >
          {databaseHealthy
            ? t('routes.health.databaseActive')
            : t('routes.health.databaseUnavailable')}
        </StatusChip>
        <StatusChip
          dotLabel={
            providersReady ? t('routes.health.providerReady') : t('routes.health.providerMissing')
          }
          tone={providersReady ? 'success' : 'warning'}
        >
          {providersReady ? t('routes.health.providerReady') : t('routes.health.providerMissing')}
        </StatusChip>
        <StatusChip
          dotLabel={modelReady ? t('routes.health.modelReady') : t('routes.health.modelMissing')}
          tone={modelReady ? 'success' : 'warning'}
        >
          {modelReady ? t('routes.health.modelReady') : t('routes.health.modelMissing')}
        </StatusChip>
        <StatusChip
          dotLabel={
            embeddingsReady
              ? t('routes.health.embeddingsReady')
              : t('routes.health.embeddingsMissing')
          }
          tone={embeddingsReady ? 'success' : 'warning'}
        >
          {embeddingsReady
            ? t('routes.health.embeddingsReady')
            : t('routes.health.embeddingsMissing')}
        </StatusChip>
      </div>
      <div className={styles.jobList} aria-label={t('routes.health.activeJobs')}>
        {jobs.length === 0 ? (
          <StatusChip dotLabel={t('routes.health.noActiveJobs')} tone="success">
            {t('routes.health.noActiveJobs')}
          </StatusChip>
        ) : (
          jobs.map((job) => (
            <div className={styles.jobRow} key={job.id}>
              <strong>{job.userStatus}</strong>
              <span>
                {t('routes.health.progressLabel', { value: Math.round(job.progress * 100) })}
              </span>
            </div>
          ))
        )}
      </div>
    </>
  );
}

function serviceHealthTone(
  status: IpcResponse<'health:get'>['database']['status'],
): 'success' | 'warning' | 'danger' {
  if (status === 'ok') {
    return 'success';
  }

  return status === 'warning' ? 'warning' : 'danger';
}

function toUserFacingError(error: unknown): UserFacingError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string' &&
    'code' in error.userFacing &&
    typeof error.userFacing.code === 'string'
  ) {
    return error.userFacing as UserFacingError;
  }

  return {
    code: 'internal',
    message: 'Не удалось выполнить действие. Попробуйте еще раз.',
  };
}
