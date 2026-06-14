import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useMemo, useState, type JSX } from 'react';
import { memoryQueryKeys } from '@features/memory/memory-query-keys';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { UserFacingError } from '@shared/ipc';
import { Button } from '@shared/ui';
import {
  StorySceneCompletionReviewEditor,
  type StorySceneCompletionReviewApplyPayload,
} from './StorySceneCompletionReviewDialog';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { toStorySessionUserFacingError } from './session/story-session-screen-errors';
import styles from './StorySceneCompletionReviewScreen.module.css';

type StorySceneCompletionReviewScreenProps = {
  readonly onApplied?: (() => Promise<void> | void) | undefined;
  readonly onBackToSession: () => Promise<void> | void;
  readonly projectId: string;
  readonly sessionId: string;
};

export function StorySceneCompletionReviewScreen({
  onApplied,
  onBackToSession,
  projectId,
  sessionId,
}: StorySceneCompletionReviewScreenProps): JSX.Element {
  const queryClient = useQueryClient();
  const [applyError, setApplyError] = useState<UserFacingError | null>(null);
  const sessionQuery = useQuery({
    queryFn: () => window.infinity.sessions.get({ id: sessionId }),
    queryKey: storyScenePreparationSessionQueryKey(sessionId),
  });
  const reviewQueryKey = useMemo(
    () => ['storyScenes', 'completionReview', projectId, sessionId] as const,
    [projectId, sessionId],
  );
  const reviewQuery = useQuery({
    queryFn: () => window.infinity.storyScenes.getCompletionReview({ projectId, sessionId }),
    queryKey: reviewQueryKey,
  });
  const review = reviewQuery.data?.status === 'pending' ? reviewQuery.data : null;
  const sceneTitle = sessionQuery.data?.title ?? 'Сцена';
  const applyMutation = useMutation({
    mutationFn: (payload: StorySceneCompletionReviewApplyPayload) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.applyCompletionReview({
        projectId,
        sessionId,
        reviewId: review.id,
        ...payload,
      });
    },
    onError: (error) => {
      setApplyError(toStorySessionUserFacingError(error, 'Не удалось применить завершение сцены.'));
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
      void queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.projectMemory(projectId, sessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.projectMemory(projectId, null),
      });
      void queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.events(projectId) });
      void onApplied?.();
    },
  });

  function handleBack(): void {
    void onBackToSession();
  }

  return (
    <section aria-labelledby="story-completion-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <CheckCircle2 size={16} aria-hidden="true" />
            Завершение сцены
          </span>
          <h1 id="story-completion-title">Завершение сцены</h1>
          <p>{sceneTitle}</p>
        </div>
        <div className={styles.actions}>
          <Button disabled={applyMutation.isPending} onClick={handleBack} variant="secondary">
            <ArrowLeft size={16} aria-hidden="true" />
            Назад к сцене
          </Button>
        </div>
      </header>

      {renderContent()}
    </section>
  );

  function renderContent(): JSX.Element {
    if (reviewQuery.isPending) {
      return <p className={styles.message}>Загружаем завершение сцены...</p>;
    }

    if (reviewQuery.isError) {
      return (
        <p className={styles.message} role="alert">
          Не удалось загрузить завершение сцены.
        </p>
      );
    }

    if (review === null) {
      return (
        <main className={styles.emptyPanel}>
          <h2>Нет ожидающего завершения сцены.</h2>
          <p>Сцену можно открыть обратно или запустить завершение заново из экрана сцены.</p>
          <Button onClick={handleBack} variant="secondary">
            <ArrowLeft size={16} aria-hidden="true" />
            Назад к сцене
          </Button>
        </main>
      );
    }

    return (
      <main className={styles.layout}>
        <section aria-label="Ревью завершения сцены" className={styles.reviewPanel}>
          <StorySceneCompletionReviewEditor
            error={applyError}
            isApplying={applyMutation.isPending}
            onApply={(payload) => applyMutation.mutate(payload)}
            onCancel={handleBack}
            review={review}
          />
        </section>
      </main>
    );
  }
}
