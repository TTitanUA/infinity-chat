import type { JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Clock3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ChatScreen } from '@features/chat';
import type { IpcResponse } from '@shared/ipc';
import { Badge, Button, StatusChip } from '@shared/ui';
import styles from './ProjectSessionScreen.module.css';

type ProjectSessionScreenProps = {
  readonly highlightedMessageId?: string | null;
  readonly navigateToSessionMessage?:
    | ((messageId: string, sessionId: string) => Promise<void> | void)
    | undefined;
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onProjectDeleted?: (() => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;

export function ProjectSessionScreen({
  highlightedMessageId = null,
  navigateToSessionMessage,
  onBackToProject,
  onProjectDeleted,
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  const { t } = useTranslation();
  const projectQuery = useQuery({
    queryFn: () => window.infinity.projects.get({ id: projectId }),
    queryKey: ['project-session-project', projectId],
  });
  const sessionQuery = useQuery({
    enabled: projectQuery.data?.type === 'interactive-story',
    queryFn: () => window.infinity.sessions.get({ id: sessionId }),
    queryKey: ['project-session-session', sessionId],
  });

  if (projectQuery.isPending) {
    return (
      <section className={styles.screen} aria-labelledby="story-session-loading-title">
        <h1 className={styles.screenTitle} id="story-session-loading-title">
          {t('storySession.loading')}
        </h1>
        <p className={styles.statusText}>{t('storySession.loading')}</p>
      </section>
    );
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <section className={styles.screen} aria-labelledby="story-session-error-title">
        <h1 className={styles.screenTitle} id="story-session-error-title">
          {t('storySession.loadError')}
        </h1>
        <p className={styles.statusText}>{t('storySession.loadError')}</p>
      </section>
    );
  }

  if (projectQuery.data.type === 'interactive-story') {
    return (
      <StorySessionPlaceholder
        onBackToProject={onBackToProject}
        project={projectQuery.data}
        session={sessionQuery.data ?? null}
      />
    );
  }

  return (
    <ChatScreen
      highlightedMessageId={highlightedMessageId}
      navigateToSessionMessage={navigateToSessionMessage}
      onBackToProject={onBackToProject}
      onProjectDeleted={onProjectDeleted}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}

type StorySessionPlaceholderProps = {
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly project: Project;
  readonly session: Session | null;
};

function StorySessionPlaceholder({
  onBackToProject,
  project,
  session,
}: StorySessionPlaceholderProps): JSX.Element {
  const { t } = useTranslation();
  const sessionTitle = session?.title ?? t('storySession.defaultSceneTitle');

  return (
    <section className={styles.screen} aria-labelledby="story-session-title">
      {onBackToProject ? (
        <div className={styles.topActions}>
          <Button className={styles.backButton} onClick={onBackToProject}>
            <ArrowLeft size={16} aria-hidden="true" />
            {t('routes.session.backToProject')}
          </Button>
        </div>
      ) : null}
      <div className={styles.placeholder}>
        <div className={styles.iconShell} aria-hidden="true">
          <BookOpen size={24} />
        </div>
        <div className={styles.titleBlock}>
          <Badge tone="info">{t('routes.projects.type.interactiveStory')}</Badge>
          <h1 id="story-session-title">{t('storySession.title')}</h1>
          <p>{t('storySession.description')}</p>
        </div>
        <dl className={styles.metaGrid}>
          <div>
            <dt>{t('storySession.project')}</dt>
            <dd>{project.title}</dd>
          </div>
          <div>
            <dt>{t('storySession.scene')}</dt>
            <dd>{sessionTitle}</dd>
          </div>
          <div>
            <dt>{t('storySession.phase')}</dt>
            <dd>
              <StatusChip dotLabel={t('storySession.phaseDraft')} tone="warning">
                <Clock3 size={14} aria-hidden="true" />
                {t('storySession.phaseDraft')}
              </StatusChip>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
