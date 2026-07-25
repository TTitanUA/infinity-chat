import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, LoaderCircle, RefreshCw, Sparkles, XCircle } from 'lucide-react';
import { useState, type JSX } from 'react';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import {
  storyCompletionGatheringSectionIds,
  type StoryCompletionGathering,
  type StoryCompletionGatheringSectionId,
} from '@shared/story-completion';
import { Button, StatusDot } from '@shared/ui';
import {
  getCompletionGatheringSectionStatusLabel,
  getCompletionGatheringSectionUiStatus,
  hasGatheringGaps,
  hasGatheringPendingOrFailed,
  isGatheringComplete,
  selectRunnableCompletionSections,
  STORY_COMPLETION_GATHERING_SECTION_LABELS,
  type StoryCompletionGatheringSectionUiStatus,
} from './story-completion-gathering-model';
import { getStoryCompletionGatheringFromSession, type StorySession } from './story-session-model';
import { toStorySessionUserFacingError } from './session/story-session-screen-errors';
import styles from './StorySceneCompletionReviewScreen.module.css';

type StorySceneCompletionGatheringPanelProps = {
  readonly onBackToSession: () => void;
  readonly projectId: string;
  readonly session: StorySession;
  readonly sessionId: string;
};

/**
 * Третье состояние экрана завершения (00plans/story-completion-gathering-plan.md): сцена в фазе
 * ready|playing (сбор ещё не запущен) или completing (сбор идёт/приостановлен) — и ещё нет ни
 * pending, ни applied completionReview. Клиент сам ведёт оркестрацию: волна секций → следующая волна
 * по зависимостям → авто-финализация, когда все 9 done|skipped. Партиалы персистятся на сервере
 * посекционно (settings.story.completionGathering) — уйти с экрана и вернуться не теряет прогресс,
 * это просто пауза («Продолжить сбор»).
 */
export function StorySceneCompletionGatheringPanel({
  onBackToSession,
  projectId,
  session,
  sessionId,
}: StorySceneCompletionGatheringPanelProps): JSX.Element {
  const queryClient = useQueryClient();
  const [inFlight, setInFlight] = useState<ReadonlySet<StoryCompletionGatheringSectionId>>(
    new Set(),
  );
  const [isBusy, setIsBusy] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gathering = getStoryCompletionGatheringFromSession(session);

  const sessionQueryKey = storyScenePreparationSessionQueryKey(sessionId);
  const reviewQueryKey = ['storyScenes', 'completionReview', projectId, sessionId] as const;

  async function runSection(
    section: StoryCompletionGatheringSectionId,
  ): Promise<StoryCompletionGathering> {
    const result = await window.infinity.storyScenes.runCompletionSection({
      projectId,
      section,
      sessionId,
    });

    queryClient.setQueryData(sessionQueryKey, result.session);

    return result.gathering;
  }

  // Прогоняет волны, пока есть runnable-секции (зависимости у оставшихся pending ещё не done|skipped
  // либо ничего не осталось), не финализирует сама — вызывающая сторона решает, звать ли finalize.
  async function driveWaves(initial: StoryCompletionGathering): Promise<StoryCompletionGathering> {
    let current = initial;

    for (;;) {
      const runnable = selectRunnableCompletionSections(current, new Set());

      if (runnable.length === 0) {
        return current;
      }

      setInFlight(new Set(runnable));
      // «Последний ответ — истина» (план, п.5): каждый успешный runCompletionSection возвращает уже
      // смёрженный на сервере gathering, поэтому берём именно тот, что реально пришёл ПОСЛЕДНИМ по
      // времени разрешения промиса — не по порядку в массиве.
      let latest = current;

      await Promise.all(
        runnable.map(async (section) => {
          latest = await runSection(section);
        }),
      );

      current = latest;
    }
  }

  async function finalizeIfComplete(gathering: StoryCompletionGathering): Promise<void> {
    if (!isGatheringComplete(gathering)) {
      return;
    }

    const finalized = await window.infinity.storyScenes.finalizeCompletionGathering({
      projectId,
      sessionId,
    });

    queryClient.setQueryData(sessionQueryKey, finalized.session);
    queryClient.setQueryData(reviewQueryKey, finalized.review);
  }

  async function runCycle(
    initial: StoryCompletionGathering,
    retrySection?: StoryCompletionGatheringSectionId,
  ): Promise<void> {
    setError(null);
    setIsBusy(true);

    try {
      let current = initial;

      if (retrySection !== undefined) {
        setInFlight(new Set([retrySection]));
        current = await runSection(retrySection);
      }

      const settled = await driveWaves(current);

      await finalizeIfComplete(settled);
    } catch (thrown) {
      setError(toStorySessionUserFacingError(thrown, 'Не удалось прогнать сбор итогов.').message);
    } finally {
      setIsBusy(false);
      setInFlight(new Set());
    }
  }

  async function handleStart(): Promise<void> {
    setError(null);
    setIsBusy(true);

    let started: StoryCompletionGathering;

    try {
      const result = await window.infinity.storyScenes.startCompletionGathering({
        projectId,
        sessionId,
      });

      queryClient.setQueryData(sessionQueryKey, result.session);
      started = result.gathering;
    } catch (thrown) {
      setError(toStorySessionUserFacingError(thrown, 'Не удалось начать сбор итогов.').message);
      setIsBusy(false);
      return;
    }

    await runCycle(started);
  }

  function handleContinue(): void {
    if (gathering === null || isBusy) {
      return;
    }

    void runCycle(gathering);
  }

  function handleRetry(section: StoryCompletionGatheringSectionId): void {
    if (gathering === null || isBusy) {
      return;
    }

    void runCycle(gathering, section);
  }

  async function handleFinalizeWithGaps(): Promise<void> {
    setError(null);
    setIsBusy(true);

    try {
      const finalized = await window.infinity.storyScenes.finalizeCompletionGathering({
        projectId,
        sessionId,
      });

      queryClient.setQueryData(sessionQueryKey, finalized.session);
      queryClient.setQueryData(reviewQueryKey, finalized.review);
    } catch (thrown) {
      setError(
        toStorySessionUserFacingError(thrown, 'Не удалось завершить сбор с пропусками.').message,
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCancel(): Promise<void> {
    setError(null);
    setIsCancelling(true);

    try {
      const nextSession = await window.infinity.storyScenes.cancelCompletionGathering({
        projectId,
        sessionId,
      });

      queryClient.setQueryData(sessionQueryKey, nextSession);
      onBackToSession();
    } catch (thrown) {
      setError(toStorySessionUserFacingError(thrown, 'Не удалось отменить сбор итогов.').message);
    } finally {
      setIsCancelling(false);
    }
  }

  if (gathering === null) {
    return (
      <main className={styles.emptyPanel}>
        <h2>Сбор итогов сцены</h2>
        <p>
          Сбор прогонит {storyCompletionGatheringSectionIds.length} секций извлечения (~по одному
          LLM-вызову на каждую). Во время сбора сцена заморожена: ходы и правки недоступны до
          финализации или отмены.
        </p>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.inlineActions}>
          <Button disabled={isBusy} onClick={() => void handleStart()} variant="primary">
            <Sparkles aria-hidden="true" size={16} />
            Собрать итоги сцены
          </Button>
          <Button disabled={isBusy} onClick={onBackToSession} variant="secondary">
            <ArrowLeft aria-hidden="true" size={16} />
            Вернуться к сцене
          </Button>
        </div>
      </main>
    );
  }

  const showContinue = !isBusy && hasGatheringPendingOrFailed(gathering);
  const showFinalizeWithGaps = !isBusy && hasGatheringGaps(gathering);

  return (
    <main className={styles.reviewPanel}>
      <h2>Сбор итогов сцены</h2>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <ul aria-label="Секции сбора итогов" className={styles.gatheringList} role="list">
        {storyCompletionGatheringSectionIds.map((section) => {
          const label = STORY_COMPLETION_GATHERING_SECTION_LABELS[section];
          const uiStatus = getCompletionGatheringSectionUiStatus(gathering, section, inFlight);
          const sectionState = gathering.sections[section];

          return (
            <li className={styles.gatheringRow} key={section}>
              <div className={styles.gatheringRowMain}>
                <span className={styles.gatheringRowLabel}>
                  <SectionStatusIcon status={uiStatus} />
                  {label}
                </span>
                <span className={styles.gatheringRowStatus}>
                  {getCompletionGatheringSectionStatusLabel(uiStatus)}
                  {uiStatus === 'failed' && sectionState.error ? ` — ${sectionState.error}` : ''}
                </span>
              </div>
              {uiStatus === 'failed' ? (
                <Button
                  aria-label={`Повторить секцию «${label}»`}
                  disabled={isBusy}
                  onClick={() => handleRetry(section)}
                  variant="secondary"
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Повторить
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className={styles.gatheringFooter}>
        {/* Отмена доступна даже пока волна секций в полёте — «я передумал» должно уметь прервать
            прогон, а не ждать его окончания (единственный собственный гейт — повторный клик). */}
        <Button disabled={isCancelling} onClick={() => void handleCancel()} variant="secondary">
          <XCircle aria-hidden="true" size={16} />
          Отменить сбор
        </Button>
        {showContinue ? (
          <Button disabled={isBusy} onClick={handleContinue} variant="secondary">
            <RefreshCw aria-hidden="true" size={16} />
            Продолжить сбор
          </Button>
        ) : null}
        {showFinalizeWithGaps ? (
          <Button disabled={isBusy} onClick={() => void handleFinalizeWithGaps()} variant="primary">
            Завершить с пропусками
          </Button>
        ) : null}
      </div>
    </main>
  );
}

function SectionStatusIcon({
  status,
}: {
  readonly status: StoryCompletionGatheringSectionUiStatus;
}): JSX.Element | null {
  if (status === 'running') {
    return <LoaderCircle aria-hidden="true" className={styles.gatheringSpinner} size={15} />;
  }

  if (status === 'done') {
    return <StatusDot label="готово" tone="success" />;
  }

  if (status === 'failed') {
    return <StatusDot label="ошибка" tone="danger" />;
  }

  if (status === 'skipped') {
    return <StatusDot label="пропущена" tone="info" />;
  }

  return null;
}
