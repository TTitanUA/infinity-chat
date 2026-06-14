import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Save } from 'lucide-react';
import { useMemo, useState, type JSX } from 'react';
import { memoryQueryKeys } from '@features/memory/memory-query-keys';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { IpcRequest, IpcResponse, UserFacingError } from '@shared/ipc';
import { Button } from '@shared/ui';
import type { StorySceneCompletionReviewApplyPayload } from './StorySceneCompletionReviewDialog';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { toStorySessionUserFacingError } from './session/story-session-screen-errors';
import styles from './StorySceneCompletionReviewScreen.module.css';

type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;
type CompletionReviewStep = IpcRequest<'storyScenes:applyCompletionReviewStep'>['step'];
type CompletionReviewDecision = CompletionReview['sceneSummary']['decision'];
type CompletionReviewDraftSceneSummary = NonNullable<
  StorySceneCompletionReviewApplyPayload['sceneSummary']
>;
type CompletionReviewDraftMemoryPromotions = NonNullable<
  StorySceneCompletionReviewApplyPayload['memoryPromotions']
>;
type CompletionReviewDraftCanonEvents = NonNullable<
  StorySceneCompletionReviewApplyPayload['canonEvents']
>;
type CompletionReviewDraftPatchNotes = NonNullable<
  StorySceneCompletionReviewApplyPayload['patchNotes']
>;

type CompletionReviewDraft = {
  readonly sceneSummary: CompletionReviewDraftSceneSummary;
  readonly memoryPromotions: CompletionReviewDraftMemoryPromotions;
  readonly canonEvents: CompletionReviewDraftCanonEvents;
  readonly patchNotes: CompletionReviewDraftPatchNotes;
};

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

  const applyStepMutation = useMutation({
    mutationFn: ({
      payload,
      step,
    }: {
      readonly payload: StorySceneCompletionReviewApplyPayload;
      readonly step: CompletionReviewStep;
    }) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.applyCompletionReviewStep({
        projectId,
        sessionId,
        reviewId: review.id,
        step,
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
    },
  });
  const finalizeMutation = useMutation({
    mutationFn: () => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.finalizeCompletionReview({
        projectId,
        sessionId,
        reviewId: review.id,
      });
    },
    onError: (error) => {
      setApplyError(toStorySessionUserFacingError(error, 'Не удалось завершить применение.'));
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
      void onApplied?.();
    },
  });
  const isApplying = applyStepMutation.isPending || finalizeMutation.isPending;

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
          <Button disabled={isApplying} onClick={handleBack} variant="secondary">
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
          <StorySceneCompletionReviewStepEditor
            error={applyError}
            isApplying={isApplying}
            key={getCompletionReviewDraftKey(review)}
            onApplyStep={(step, payload) => applyStepMutation.mutate({ step, payload })}
            onCancel={handleBack}
            onFinalize={() => finalizeMutation.mutate()}
            review={review}
          />
        </section>
      </main>
    );
  }
}

function StorySceneCompletionReviewStepEditor({
  error,
  isApplying,
  onApplyStep,
  onCancel,
  onFinalize,
  review,
}: {
  readonly error: UserFacingError | null;
  readonly isApplying: boolean;
  readonly onApplyStep: (
    step: CompletionReviewStep,
    payload: StorySceneCompletionReviewApplyPayload,
  ) => void;
  readonly onCancel: () => void;
  readonly onFinalize: () => void;
  readonly review: CompletionReview;
}): JSX.Element {
  const [draft, setDraft] = useState(() => createCompletionReviewDraft(review));
  const canFinalize = !hasIncompleteApprovedItems(review) && !hasAnyDraftChanges(review, draft);

  function updateSceneSummary(update: Partial<NonNullable<CompletionReviewDraft['sceneSummary']>>) {
    setDraft({
      ...draft,
      sceneSummary: {
        ...draft.sceneSummary,
        ...update,
      },
    });
  }

  function updateMemoryPromotion(
    id: string,
    update: Partial<CompletionReviewDraft['memoryPromotions'][number]>,
  ) {
    setDraft({
      ...draft,
      memoryPromotions: draft.memoryPromotions.map((item) =>
        item.id === id ? { ...item, ...update } : item,
      ),
    });
  }

  function updateCanonEvent(
    id: string,
    update: Partial<CompletionReviewDraft['canonEvents'][number]>,
  ) {
    setDraft({
      ...draft,
      canonEvents: draft.canonEvents.map((item) =>
        item.id === id ? { ...item, ...update } : item,
      ),
    });
  }

  function updatePatchNote(
    id: string,
    update: Partial<CompletionReviewDraft['patchNotes'][number]>,
  ) {
    setDraft({
      ...draft,
      patchNotes: draft.patchNotes.map((item) =>
        item.id === id ? { ...item, ...update } : item,
      ),
    });
  }

  return (
    <div className={styles.stepEditor}>
      {error ? <p className={styles.error}>{error.message}</p> : null}
      <div className={styles.stepGrid}>
        <StepSection
          actionLabel="Сохранить итог"
          disabled={isApplying}
          isComplete={isSceneSummaryComplete(review, draft)}
          onApply={() => onApplyStep('scene-summary', { sceneSummary: draft.sceneSummary })}
          statusLabel={getSceneSummaryStatus(review, draft)}
          title="Итог сцены"
        >
          <ReviewItem
            checked={draft.sceneSummary.decision === 'approved'}
            disabled={isApplying || review.sceneSummary.appliedStoryEventId !== undefined}
            label="Утвердить итог сцены"
            meta={['Тип: итог сцены', 'Владелец: сцена']}
            onCheckedChange={(decision) => updateSceneSummary({ decision })}
            onTextChange={(text) => updateSceneSummary({ text })}
            textAreaLabel="Итог сцены"
            value={draft.sceneSummary.text}
          />
        </StepSection>

        <StepSection
          actionLabel="Применить память"
          disabled={isApplying || draft.memoryPromotions.length === 0}
          isComplete={isMemoryComplete(review, draft)}
          onApply={() => onApplyStep('memory-promotions', { memoryPromotions: draft.memoryPromotions })}
          statusLabel={getMemoryStatus(review, draft)}
          title="Память проекта"
        >
          {draft.memoryPromotions.length === 0 ? (
            <p className={styles.quiet}>Нет предложений памяти.</p>
          ) : (
            draft.memoryPromotions.map((item) => {
              const source = review.memoryPromotions.find((entry) => entry.id === item.id);
              const applied = source?.appliedMemoryItemId !== undefined;

              return (
                <ReviewItem
                  checked={item.decision === 'approved'}
                  disabled={isApplying || applied}
                  key={item.id}
                  label="Память"
                  meta={[
                    'Владелец: проект',
                    `Тип: ${formatCompletionMemoryType(item.type)}`,
                    `Источник: ${formatCompletionMemorySource(source?.source ?? 'manual')}`,
                  ]}
                  onCheckedChange={(decision) => updateMemoryPromotion(item.id, { decision })}
                  onTextChange={(content) => updateMemoryPromotion(item.id, { content })}
                  textAreaLabel={`Текст памяти: ${item.content}`}
                  value={item.content ?? ''}
                />
              );
            })
          )}
        </StepSection>

        <StepSection
          actionLabel="Применить канон"
          disabled={isApplying || draft.canonEvents.length === 0}
          isComplete={isCanonComplete(review, draft)}
          onApply={() => onApplyStep('canon-events', { canonEvents: draft.canonEvents })}
          statusLabel={getCanonStatus(review, draft)}
          title="Канон истории"
        >
          {draft.canonEvents.length === 0 ? (
            <p className={styles.quiet}>Нет предложений канона.</p>
          ) : (
            draft.canonEvents.map((item) => {
              const source = review.canonEvents.find((entry) => entry.id === item.id);
              const applied = source?.appliedStoryEventId !== undefined;

              return (
                <ReviewItem
                  checked={item.decision === 'approved'}
                  disabled={isApplying || applied}
                  key={item.id}
                  label="Событие канона"
                  meta={[
                    'Владелец: история',
                    `Сцена: ${item.sceneKey ?? 'не указана'}`,
                    source?.entityLinks.length
                      ? `Связи: ${source.entityLinks.length}`
                      : 'Связи: нет',
                  ]}
                  onCheckedChange={(decision) => updateCanonEvent(item.id, { decision })}
                  onTextChange={(summary) => updateCanonEvent(item.id, { summary })}
                  textAreaLabel={`Текст канона: ${item.summary}`}
                  value={item.summary ?? ''}
                />
              );
            })
          )}
        </StepSection>

        <StepSection
          actionLabel="Сохранить правки"
          disabled={isApplying || draft.patchNotes.length === 0}
          isComplete={isPatchNotesComplete(review, draft)}
          onApply={() => onApplyStep('patch-notes', { patchNotes: draft.patchNotes })}
          statusLabel={getPatchNotesStatus(review, draft)}
          title="Заметки правок"
        >
          {draft.patchNotes.length === 0 ? (
            <p className={styles.quiet}>Нет заметок правок.</p>
          ) : (
            draft.patchNotes.map((item) => {
              const source = review.patchNotes.find((entry) => entry.id === item.id);
              const applied = source?.appliedStoryEventId !== undefined;

              return (
                <ReviewItem
                  checked={item.decision === 'approved'}
                  disabled={isApplying || applied}
                  key={item.id}
                  label="Заметка правки"
                  meta={['Владелец: история', 'Тип: служебная заметка']}
                  onCheckedChange={(decision) => updatePatchNote(item.id, { decision })}
                  onTextChange={(summary) => updatePatchNote(item.id, { summary })}
                  textAreaLabel={`Заметка правки: ${item.summary}`}
                  value={item.summary ?? ''}
                />
              );
            })
          )}
        </StepSection>
      </div>
      <div className={styles.footer}>
        <span className={styles.counter}>{getFinalizeStatus(review, draft)}</span>
        <Button disabled={isApplying} onClick={onCancel} variant="secondary">
          <ArrowLeft aria-hidden="true" size={16} />
          Назад к сцене
        </Button>
        <Button disabled={isApplying || !canFinalize} onClick={onFinalize}>
          <CheckCircle2 aria-hidden="true" size={16} />
          Завершить применение
        </Button>
      </div>
    </div>
  );
}

function StepSection({
  actionLabel,
  children,
  disabled,
  isComplete,
  onApply,
  statusLabel,
  title,
}: {
  readonly actionLabel: string;
  readonly children: JSX.Element | JSX.Element[];
  readonly disabled: boolean;
  readonly isComplete: boolean;
  readonly onApply: () => void;
  readonly statusLabel: string;
  readonly title: string;
}): JSX.Element {
  return (
    <section className={styles.stepSection}>
      <header className={styles.stepHeader}>
        <div>
          <h2>{title}</h2>
          <span className={isComplete ? styles.statusComplete : styles.statusPending}>
            {statusLabel}
          </span>
        </div>
        <Button disabled={disabled || isComplete} onClick={onApply} variant="secondary">
          <Save aria-hidden="true" size={16} />
          {actionLabel}
        </Button>
      </header>
      <div className={styles.stepItems}>{children}</div>
    </section>
  );
}

function ReviewItem({
  checked,
  disabled,
  label,
  meta,
  onCheckedChange,
  onTextChange,
  textAreaLabel,
  value,
}: {
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly meta: readonly string[];
  readonly onCheckedChange: (decision: CompletionReviewDecision) => void;
  readonly onTextChange: (value: string) => void;
  readonly textAreaLabel: string;
  readonly value: string;
}): JSX.Element {
  return (
    <article className={styles.reviewItem}>
      <div className={styles.reviewItemHeader}>
        <label className={styles.checkboxLabel}>
          <input
            checked={checked}
            disabled={disabled}
            onChange={(event) =>
              onCheckedChange(event.currentTarget.checked ? 'approved' : 'rejected')
            }
            type="checkbox"
          />
          <span>{label}</span>
        </label>
        <div className={styles.metaList}>
          {meta.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </div>
      </div>
      <textarea
        aria-label={textAreaLabel}
        className={styles.textarea}
        disabled={disabled}
        onChange={(event) => onTextChange(event.currentTarget.value)}
        value={value}
      />
    </article>
  );
}

function createCompletionReviewDraft(review: CompletionReview): CompletionReviewDraft {
  return {
    sceneSummary: {
      decision: review.sceneSummary.decision,
      text: review.sceneSummary.text,
    },
    memoryPromotions: review.memoryPromotions.map((item) => ({
      id: item.id,
      content: item.content,
      decision: item.decision,
      pinned: item.pinned,
      priority: item.priority,
      type: item.type,
    })),
    canonEvents: review.canonEvents.map((item) => ({
      id: item.id,
      decision: item.decision,
      entityLinks: item.entityLinks,
      sceneKey: item.sceneKey,
      storyTime: item.storyTime,
      summary: item.summary,
    })),
    patchNotes: review.patchNotes.map((item) => ({
      id: item.id,
      decision: item.decision,
      summary: item.summary,
    })),
  };
}

function getCompletionReviewDraftKey(review: CompletionReview): string {
  return JSON.stringify({
    id: review.id,
    updatedAt: review.updatedAt,
    sceneSummary: review.sceneSummary.appliedStoryEventId ?? null,
    memory: review.memoryPromotions.map((item) => [item.id, item.appliedMemoryItemId ?? null]),
    canon: review.canonEvents.map((item) => [item.id, item.appliedStoryEventId ?? null]),
    patchNotes: review.patchNotes.map((item) => [item.id, item.appliedStoryEventId ?? null]),
    applied: review.applied,
  });
}

function formatCompletionMemoryType(
  type: CompletionReviewDraft['memoryPromotions'][number]['type'],
): string {
  if (type === undefined) {
    return 'заметка';
  }

  switch (type) {
    case 'fact':
      return 'факт';
    case 'preference':
      return 'предпочтение';
    case 'rule':
      return 'правило';
    case 'note':
      return 'заметка';
    case 'project-state':
      return 'состояние проекта';
    case 'session-state':
      return 'состояние сцены';
  }
}

function formatCompletionMemorySource(source: CompletionReview['memoryPromotions'][number]['source']) {
  switch (source) {
    case 'candidate':
      return 'кандидат памяти';
    case 'session-memory':
      return 'память сцены';
    case 'manual':
      return 'ручная запись';
  }
}

function hasIncompleteApprovedItems(review: CompletionReview): boolean {
  return (
    (review.sceneSummary.decision === 'approved' &&
      review.sceneSummary.appliedStoryEventId === undefined) ||
    review.memoryPromotions.some(
      (item) => item.decision === 'approved' && item.appliedMemoryItemId === undefined,
    ) ||
    review.canonEvents.some(
      (item) => item.decision === 'approved' && item.appliedStoryEventId === undefined,
    ) ||
    review.patchNotes.some(
      (item) => item.decision === 'approved' && item.appliedStoryEventId === undefined,
    )
  );
}

function hasAnyDraftChanges(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return JSON.stringify(createCompletionReviewDraft(review)) !== JSON.stringify(draft);
}

function isSceneSummaryComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    !hasSceneSummaryDraftChanges(review, draft) &&
    (review.sceneSummary.decision === 'rejected' ||
      review.sceneSummary.appliedStoryEventId !== undefined)
  );
}

function isMemoryComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    !hasMemoryDraftChanges(review, draft) &&
    review.memoryPromotions.every(
      (item) => item.decision === 'rejected' || item.appliedMemoryItemId !== undefined,
    )
  );
}

function isCanonComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    !hasCanonDraftChanges(review, draft) &&
    review.canonEvents.every(
      (item) => item.decision === 'rejected' || item.appliedStoryEventId !== undefined,
    )
  );
}

function isPatchNotesComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    !hasPatchNotesDraftChanges(review, draft) &&
    review.patchNotes.every(
      (item) => item.decision === 'rejected' || item.appliedStoryEventId !== undefined,
    )
  );
}

function getSceneSummaryStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  if (hasSceneSummaryDraftChanges(review, draft)) {
    return 'Есть несохранённые правки';
  }

  if (review.sceneSummary.decision === 'rejected') {
    return 'Итог отклонён';
  }

  return review.sceneSummary.appliedStoryEventId === undefined
    ? 'Ожидает применения'
    : 'Итог сохранён';
}

function getMemoryStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  if (hasMemoryDraftChanges(review, draft)) {
    return 'Есть несохранённые правки';
  }

  if (review.memoryPromotions.length === 0) {
    return 'Нет предложений';
  }

  return isMemoryComplete(review, draft) ? 'Память применена' : 'Ожидает применения';
}

function getCanonStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  if (hasCanonDraftChanges(review, draft)) {
    return 'Есть несохранённые правки';
  }

  if (review.canonEvents.length === 0) {
    return 'Нет предложений';
  }

  return isCanonComplete(review, draft) ? 'Канон применён' : 'Ожидает применения';
}

function getPatchNotesStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  if (hasPatchNotesDraftChanges(review, draft)) {
    return 'Есть несохранённые правки';
  }

  if (review.patchNotes.length === 0) {
    return 'Нет предложений';
  }

  return isPatchNotesComplete(review, draft) ? 'Правки сохранены' : 'Ожидает применения';
}

function getFinalizeStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  if (hasAnyDraftChanges(review, draft)) {
    return 'Есть несохранённые правки';
  }

  return hasIncompleteApprovedItems(review)
    ? 'Сначала примените выбранные группы'
    : 'Можно завершать сцену';
}

function hasSceneSummaryDraftChanges(
  review: CompletionReview,
  draft: CompletionReviewDraft,
): boolean {
  return (
    review.sceneSummary.text !== draft.sceneSummary.text ||
    review.sceneSummary.decision !== draft.sceneSummary.decision
  );
}

function hasMemoryDraftChanges(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    JSON.stringify(createCompletionReviewDraft(review).memoryPromotions) !==
    JSON.stringify(draft.memoryPromotions)
  );
}

function hasCanonDraftChanges(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    JSON.stringify(createCompletionReviewDraft(review).canonEvents) !==
    JSON.stringify(draft.canonEvents)
  );
}

function hasPatchNotesDraftChanges(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return (
    JSON.stringify(createCompletionReviewDraft(review).patchNotes) !==
    JSON.stringify(draft.patchNotes)
  );
}
