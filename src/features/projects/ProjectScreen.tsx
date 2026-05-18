import { useEffect, useState, type JSX } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { projectSessionPath } from '@app/routing/routePaths';
import { Badge } from '@shared/ui';
import styles from './ProjectWorkspace.module.css';

type ProjectScreenProps = {
  readonly projectId: string;
};

type ProjectRouteState = 'loading' | 'empty' | 'error';
type ScopedProjectRouteState = {
  readonly projectId: string;
  readonly status: ProjectRouteState;
};

export function ProjectScreen({ projectId }: ProjectScreenProps): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [routeState, setRouteState] = useState<ScopedProjectRouteState>({
    projectId,
    status: 'loading',
  });

  useEffect(() => {
    let cancelled = false;

    window.infinity.sessions
      .list({ projectId })
      .then((sessions) => {
        if (cancelled) {
          return;
        }

        const targetSession = sessions.find((session) => session.status === 'active') ?? sessions[0];

        if (!targetSession) {
          setRouteState({ projectId, status: 'empty' });
          return;
        }

        void navigate({
          to: projectSessionPath(projectId, targetSession.id),
          replace: true,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setRouteState({ projectId, status: 'error' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [navigate, projectId]);

  const currentStatus = routeState.projectId === projectId ? routeState.status : 'loading';
  const description =
    currentStatus === 'loading'
      ? t('routes.project.openingChat')
      : currentStatus === 'error'
        ? t('routes.project.sessionsLoadError')
        : t('routes.project.noSessions');

  return (
    <section className={styles.workspace} aria-labelledby="project-title">
      <div className={styles.center}>
        <Badge tone="info">{projectId}</Badge>
        <h1 id="project-title">{t('routes.project.title')}</h1>
        <p>{description}</p>
      </div>
    </section>
  );
}
