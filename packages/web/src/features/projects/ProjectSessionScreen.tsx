import type { JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ChatScreen } from '@features/chat';
import { StorySceneScreen, StorySessionScreen } from '@features/story';
import { getStorySessionState } from '@features/story/story-session-model';
import { Badge, Button } from '@shared/ui';
import styles from './ProjectSessionScreen.module.css';
import { storyScenePreparationSessionQueryKey } from './story-scene-query-keys';

type ProjectSessionScreenProps = {
  readonly highlightedMessageId?: string | null;
  readonly navigateToSessionMessage?:
    | ((messageId: string, sessionId: string) => Promise<void> | void)
    | undefined;
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onOpenCompletionReview?: (() => Promise<void> | void) | undefined;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly onProjectDeleted?: (() => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  highlightedMessageId = null,
  navigateToSessionMessage,
  onBackToProject,
  onOpenCompletionReview,
  onOpenScene,
  onProjectDeleted,
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  const { t } = useTranslation();
  const projectQuery = useQuery({
    queryFn: () => window.infinity.projects.get({ id: projectId }),
    queryKey: ['project-session-project', projectId],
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
      <StoryProjectSessionGate
        onBackToProject={onBackToProject}
        onOpenCompletionReview={onOpenCompletionReview}
        onOpenScene={onOpenScene}
        projectId={projectId}
        sessionId={sessionId}
      />
    );
  }

  if (projectQuery.data.type === 'roleplay') {
    return (
      <UnsupportedProjectTypePlaceholder
        onBackToProject={onBackToProject}
        projectType={projectQuery.data.type}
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

type StoryProjectSessionGateProps = {
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onOpenCompletionReview?: (() => Promise<void> | void) | undefined;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

function StoryProjectSessionGate({
  onBackToProject,
  onOpenCompletionReview,
  onOpenScene,
  projectId,
  sessionId,
}: StoryProjectSessionGateProps): JSX.Element {
  const { t } = useTranslation();
  const sessionQuery = useQuery({
    queryFn: () => window.infinity.sessions.get({ id: sessionId }),
    queryKey: storyScenePreparationSessionQueryKey(sessionId),
  });

  if (sessionQuery.isPending) {
    return (
      <section className={styles.screen} aria-labelledby="story-session-loading-title">
        <h1 className={styles.screenTitle} id="story-session-loading-title">
          {t('storySession.loading')}
        </h1>
        <p className={styles.statusText}>{t('storySession.loading')}</p>
      </section>
    );
  }

  if (sessionQuery.isError || !sessionQuery.data) {
    return (
      <section className={styles.screen} aria-labelledby="story-session-error-title">
        <h1 className={styles.screenTitle} id="story-session-error-title">
          {t('storySession.loadError')}
        </h1>
        <p className={styles.statusText}>{t('storySession.loadError')}</p>
      </section>
    );
  }

  const sessionState = getStorySessionState(sessionQuery.data);

  // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): фаза 'completing' —
  // не isPlayable (ходы заблокированы) и не isReadOnly (это не «сцена завершена», а «идёт сбор») —
  // но экран должен остаться StorySessionScreen (транскрипт + замороженный композер с баннером на
  // экран завершения), а не откатываться на StorySceneScreen (превью подготовки).
  if (!sessionState.isPlayable && !sessionState.isReadOnly && !sessionState.isCompleting) {
    return (
      <StorySceneScreen
        onBackToProject={onBackToProject ?? noop}
        onOpenScene={onOpenScene}
        projectId={projectId}
        sceneId={sessionId}
      />
    );
  }

  return (
    <StorySessionScreen
      onBackToProject={onBackToProject}
      onOpenCompletionReviewPage={onOpenCompletionReview}
      projectId={projectId}
      session={sessionQuery.data}
      sessionId={sessionId}
    />
  );
}

function noop(): void {}

type UnsupportedProjectTypePlaceholderProps = {
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly projectType: string;
};

function UnsupportedProjectTypePlaceholder({
  onBackToProject,
  projectType,
}: UnsupportedProjectTypePlaceholderProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.screen} aria-labelledby="unsupported-project-type-title">
      {onBackToProject ? (
        <div className={styles.topActions}>
          <Button className={styles.backButton} onClick={onBackToProject}>
            <ArrowLeft size={16} aria-hidden="true" />
            {t('routes.session.backToProject')}
          </Button>
        </div>
      ) : null}
      <div className={styles.placeholder}>
        <div className={styles.titleBlock}>
          <Badge tone="warning">
            {projectType === 'roleplay' ? t('routes.projects.type.roleplay') : projectType}
          </Badge>
          <h1 id="unsupported-project-type-title">{t('storySession.unsupported.title')}</h1>
          <p>{t('storySession.unsupported.description')}</p>
        </div>
      </div>
    </section>
  );
}
