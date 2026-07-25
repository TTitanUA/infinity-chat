import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CheckCircle2, ChevronDown, RefreshCw, Save, XCircle } from 'lucide-react';
import { useMemo, useState, type JSX } from 'react';
import { memoryQueryKeys } from '@features/memory/memory-query-keys';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { IpcRequest, IpcResponse, UserFacingError } from '@shared/ipc';
import type {
  StoryCompletionCanonFactResult,
  StoryCompletionStorylineResult,
} from '@shared/story-completion';
import { Button, StatusChip, Tabs, tabPanelId } from '@shared/ui';
import {
  buildCanonFactRenderItems,
  buildStorylineRenderItems,
  canonFactFieldDefinitions,
  createCanonFactDrafts,
  createStorylineDrafts,
  getCodexSectionStatus,
  isCodexCandidateApplicable,
  isCodexSectionComplete,
  storylineFieldDefinitions,
  type CompletionReviewCanonFactDraft,
  type CompletionReviewStorylineDraft,
} from './story-completion-review-codex-model';
import {
  buildStoryDurableChannelGroups,
  type StoryDurableReviewChannel,
  type StoryDurableVerdict,
} from './story-completion-entity-review-model';
import {
  buildCompletionReviewSections,
  formatCodexExtractionIssues,
  type CompletionReviewSectionId,
} from './story-completion-review-sections-model';
import { StoryCompletionCodexReviewItems } from './StoryCompletionCodexReviewSection';
import { StorySceneCompletionReviewReadOnlyView } from './StorySceneCompletionReviewReadOnlyView';
import {
  formatSceneCheckpointRangeLabel,
  formatSceneCheckpointStatusLabel,
  type StorySceneCheckpoint,
} from './story-scene-checkpoint-model';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { toStorySessionUserFacingError } from './session/story-session-screen-errors';
import { StorySceneCompletionGatheringPanel } from './StorySceneCompletionGatheringPanel';
import { getStorySessionState } from './story-session-model';
import styles from './StorySceneCompletionReviewScreen.module.css';

type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;
type CompletionReviewStep = IpcRequest<'storyScenes:applyCompletionReviewStep'>['step'];
type CompletionReviewDecision = CompletionReview['sceneSummary']['decision'];
type CompletionReviewMemoryReflectionAction = CompletionReview['memoryReflections'][number]['action'];
type StorySceneCompletionReviewApplyPayload = Pick<
  IpcRequest<'storyScenes:applyCompletionReviewStep'>,
  | 'attributeChanges'
  | 'beliefChanges'
  | 'phantomChanges'
  | 'canonEvents'
  | 'canonFacts'
  | 'memoryPromotions'
  | 'memoryReflections'
  | 'relationChanges'
  | 'sceneSummary'
  | 'storylineUpdates'
>;
type CompletionReviewDraftSceneSummary = NonNullable<
  StorySceneCompletionReviewApplyPayload['sceneSummary']
>;
type CompletionReviewDraftMemoryPromotions = NonNullable<
  StorySceneCompletionReviewApplyPayload['memoryPromotions']
>;
type CompletionReviewDraftMemoryReflections = NonNullable<
  StorySceneCompletionReviewApplyPayload['memoryReflections']
>;
type CompletionReviewDraftMemoryReflection = CompletionReviewDraftMemoryReflections[number];
type CompletionReviewDraftMemoryReflectionResult = NonNullable<
  CompletionReviewDraftMemoryReflection['result']
>;
type CompletionReviewDraftCanonEvents = NonNullable<
  StorySceneCompletionReviewApplyPayload['canonEvents']
>;

type CompletionReviewDurableDecision = {
  readonly id: string;
  readonly decision: CompletionReviewDecision;
};

type CompletionReviewDraft = {
  readonly sceneSummary: CompletionReviewDraftSceneSummary;
  readonly memoryPromotions: CompletionReviewDraftMemoryPromotions;
  readonly memoryReflections: CompletionReviewDraftMemoryReflections;
  readonly canonEvents: CompletionReviewDraftCanonEvents;
  readonly canonFacts: CompletionReviewCanonFactDraft[];
  readonly storylineUpdates: CompletionReviewStorylineDraft[];
  readonly relationChanges: CompletionReviewDurableDecision[];
  readonly attributeChanges: CompletionReviewDurableDecision[];
  readonly beliefChanges: CompletionReviewDurableDecision[];
  readonly phantomChanges: CompletionReviewDurableDecision[];
};

type CompletionReviewDurableChannel =
  | 'relationChanges'
  | 'attributeChanges'
  | 'beliefChanges'
  | 'phantomChanges';
type CheckpointDraft = {
  readonly content: string;
  readonly instructions: string;
};
type CheckpointDrafts = Record<string, CheckpointDraft>;
type MemoryReflectionInstructionDrafts = Record<string, string>;
type CheckpointAction =
  | {
      readonly kind: 'approve';
      readonly checkpointId: string;
    }
  | {
      readonly kind: 'exclude';
      readonly checkpointId: string;
    }
  | {
      readonly kind: 'regenerate';
      readonly checkpointId: string;
      readonly instructions: string;
    }
  | {
      readonly kind: 'update';
      readonly checkpointId: string;
      readonly content: string;
    };
type MemoryReflectionRegenerationAction = {
  readonly reflectionId: string;
  readonly instructions: string;
};
type CanonFactRegenerationAction = {
  readonly canonFactId: string;
  readonly instructions: string;
};
type StorylineRegenerationAction = {
  readonly storylineId: string;
  readonly instructions: string;
};
type DurableRegenerationAction = {
  readonly channel: StoryDurableReviewChannel;
  readonly id: string;
  readonly instructions: string;
};
type MemoryReflectionRenderItem = {
  readonly draft: CompletionReviewDraft['memoryReflections'][number];
  readonly index: number;
  readonly source: CompletionReview['memoryReflections'][number];
};
type MemoryReflectionSubjectGroup = {
  key: string;
  label: string;
  topicGroups: MemoryReflectionTopicGroup[];
};
type MemoryReflectionTopicGroup = {
  key: string;
  label: string;
  items: MemoryReflectionRenderItem[];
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
  // Lifted above the step editor (which remounts via `key` whenever the review data changes,
  // e.g. after a regenerate action) so the active tab and expanded memory groups survive
  // those remounts instead of snapping back to the defaults.
  const [activeSectionId, setActiveSectionId] = useState<CompletionReviewSectionId>('scene-summary');
  const [expandedMemoryGroups, setExpandedMemoryGroups] = useState<Record<string, boolean>>({});
  const sessionQuery = useQuery({
    queryFn: () => window.infinity.sessions.get({ id: sessionId }),
    queryKey: storyScenePreparationSessionQueryKey(sessionId),
  });
  const reviewQueryKey = useMemo(
    () => ['storyScenes', 'completionReview', projectId, sessionId] as const,
    [projectId, sessionId],
  );
  const checkpointsQueryKey = useMemo(
    () => ['storySceneCheckpoints', projectId, sessionId] as const,
    [projectId, sessionId],
  );
  const reviewQuery = useQuery({
    queryFn: () => window.infinity.storyScenes.getCompletionReview({ projectId, sessionId }),
    queryKey: reviewQueryKey,
  });
  const review = reviewQuery.data?.status === 'pending' ? reviewQuery.data : null;
  const checkpointsQuery = useQuery({
    enabled: review !== null,
    queryFn: () => window.infinity.storySceneCheckpoints.list({ projectId, sessionId }),
    queryKey: checkpointsQueryKey,
  });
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
      void queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.entities(projectId) });
    },
  });
  const checkpointMutation = useMutation({
    mutationFn: (action: CheckpointAction) => {
      const base = {
        projectId,
        sessionId,
        checkpointId: action.checkpointId,
      };

      switch (action.kind) {
        case 'approve':
          return window.infinity.storySceneCheckpoints.approve(base);
        case 'exclude':
          return window.infinity.storySceneCheckpoints.exclude(base);
        case 'regenerate':
          return window.infinity.storySceneCheckpoints.regenerate({
            ...base,
            instructions: action.instructions,
          });
        case 'update':
          return window.infinity.storySceneCheckpoints.update({
            ...base,
            content: action.content,
          });
      }
    },
    onError: (error) => {
      setApplyError(toStorySessionUserFacingError(error, 'Не удалось обновить сводку чекпоинта.'));
    },
    onSuccess: (checkpoint) => {
      setApplyError(null);
      queryClient.setQueryData<StorySceneCheckpoint[]>(checkpointsQueryKey, (current) =>
        current === undefined
          ? [checkpoint]
          : current.map((item) => (item.id === checkpoint.id ? checkpoint : item)),
      );
    },
  });
  const regenerateSummaryMutation = useMutation({
    mutationFn: (instructions: string) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.regenerateCompletionSummary({
        projectId,
        sessionId,
        reviewId: review.id,
        instructions,
      });
    },
    onError: (error) => {
      setApplyError(
        toStorySessionUserFacingError(error, 'Не удалось перегенерировать итог сцены.'),
      );
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
    },
  });
  const regenerateMemoryReflectionMutation = useMutation({
    mutationFn: (action: MemoryReflectionRegenerationAction) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.regenerateCompletionMemoryReflection({
        projectId,
        sessionId,
        reviewId: review.id,
        reflectionId: action.reflectionId,
        instructions: action.instructions,
      });
    },
    onError: (error) => {
      setApplyError(
        toStorySessionUserFacingError(
          error,
          'Не удалось перегенерировать рефлексию памяти.',
        ),
      );
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
    },
  });
  const regenerateCanonFactMutation = useMutation({
    mutationFn: (action: CanonFactRegenerationAction) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.regenerateCompletionCanonFact({
        projectId,
        sessionId,
        reviewId: review.id,
        canonFactId: action.canonFactId,
        instructions: action.instructions,
      });
    },
    onError: (error) => {
      setApplyError(toStorySessionUserFacingError(error, 'Не удалось перегенерировать факт канона.'));
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
    },
  });
  const regenerateStorylineMutation = useMutation({
    mutationFn: (action: StorylineRegenerationAction) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.regenerateCompletionStoryline({
        projectId,
        sessionId,
        reviewId: review.id,
        storylineId: action.storylineId,
        instructions: action.instructions,
      });
    },
    onError: (error) => {
      setApplyError(
        toStorySessionUserFacingError(error, 'Не удалось перегенерировать сюжетную линию.'),
      );
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
    },
  });
  const regenerateDurableMutation = useMutation({
    mutationFn: (action: DurableRegenerationAction) => {
      if (review === null) {
        throw new Error('Completion review is unavailable.');
      }

      const base = {
        projectId,
        sessionId,
        reviewId: review.id,
        instructions: action.instructions,
      };

      if (action.channel === 'relation') {
        return window.infinity.storyScenes.regenerateCompletionRelationChange({
          ...base,
          relationChangeId: action.id,
        });
      }

      if (action.channel === 'attribute') {
        return window.infinity.storyScenes.regenerateCompletionAttributeChange({
          ...base,
          attributeChangeId: action.id,
        });
      }

      if (action.channel === 'belief') {
        return window.infinity.storyScenes.regenerateCompletionBeliefChange({
          ...base,
          beliefChangeId: action.id,
        });
      }

      return window.infinity.storyScenes.regenerateCompletionPhantomChange({
        ...base,
        phantomChangeId: action.id,
      });
    },
    onError: (error) => {
      setApplyError(
        toStorySessionUserFacingError(error, 'Не удалось перегенерировать запись живого мира.'),
      );
    },
    onSuccess: (result) => {
      setApplyError(null);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), result.session);
      queryClient.setQueryData(reviewQueryKey, result.review);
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
  const isApplying =
    applyStepMutation.isPending ||
    checkpointMutation.isPending ||
    finalizeMutation.isPending ||
    regenerateSummaryMutation.isPending ||
    regenerateMemoryReflectionMutation.isPending ||
    regenerateCanonFactMutation.isPending ||
    regenerateStorylineMutation.isPending ||
    regenerateDurableMutation.isPending;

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
      const appliedReview =
        reviewQuery.data?.status === 'applied' ? reviewQuery.data : null;

      if (appliedReview !== null) {
        return (
          <main className={styles.layout}>
            <section aria-label="Завершение сцены" className={styles.reviewPanel}>
              <StorySceneCompletionReviewReadOnlyView review={appliedReview} />
            </section>
          </main>
        );
      }

      // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): фаза
      // ready|playing (сбор ещё не запускался) или completing (сбор идёт/на паузе) без готового
      // ревью — рендерим панель сбора вместо голого «нет ожидающего завершения». Иначе (сцена ещё
      // черновик, либо завершена без ревью — не должно случаться, но не должно и падать) — прежний
      // нейтральный пустой экран.
      const currentSession = sessionQuery.data;
      const sessionState = currentSession ? getStorySessionState(currentSession) : null;
      const showGatheringPanel =
        currentSession !== undefined &&
        currentSession !== null &&
        sessionState !== null &&
        (sessionState.phase === 'ready' ||
          sessionState.phase === 'playing' ||
          sessionState.isCompleting);

      if (showGatheringPanel && currentSession) {
        return (
          <StorySceneCompletionGatheringPanel
            onBackToSession={handleBack}
            projectId={projectId}
            session={currentSession}
            sessionId={sessionId}
          />
        );
      }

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
            activeSectionId={activeSectionId}
            checkpoints={checkpointsQuery.data ?? []}
            error={applyError}
            expandedMemoryGroups={expandedMemoryGroups}
            isApplying={isApplying}
            isLoadingCheckpoints={checkpointsQuery.isPending}
            key={`${getCompletionReviewDraftKey(review)}:${getCheckpointDraftKey(
              checkpointsQuery.data ?? [],
            )}`}
            onActiveSectionChange={setActiveSectionId}
            onExpandedMemoryGroupsChange={setExpandedMemoryGroups}
            onApplyStep={(step, payload) => applyStepMutation.mutate({ step, payload })}
            onApproveCheckpoint={(checkpointId) =>
              checkpointMutation.mutate({ kind: 'approve', checkpointId })
            }
            onCancel={handleBack}
            onExcludeCheckpoint={(checkpointId) =>
              checkpointMutation.mutate({ kind: 'exclude', checkpointId })
            }
            onFinalize={() => finalizeMutation.mutate()}
            onRegenerateCheckpoint={(checkpointId, instructions) =>
              checkpointMutation.mutate({ kind: 'regenerate', checkpointId, instructions })
            }
            onRegenerateSceneSummary={(instructions) =>
              regenerateSummaryMutation.mutate(instructions)
            }
            onRegenerateMemoryReflection={(reflectionId, instructions) =>
              regenerateMemoryReflectionMutation.mutate({ reflectionId, instructions })
            }
            onRegenerateCanonFact={(canonFactId, instructions) =>
              regenerateCanonFactMutation.mutate({ canonFactId, instructions })
            }
            onRegenerateStoryline={(storylineId, instructions) =>
              regenerateStorylineMutation.mutate({ storylineId, instructions })
            }
            onRegenerateDurable={(channel, id, instructions) =>
              regenerateDurableMutation.mutate({ channel, id, instructions })
            }
            onUpdateCheckpoint={(checkpointId, content) =>
              checkpointMutation.mutate({ kind: 'update', checkpointId, content })
            }
            review={review}
          />
        </section>
      </main>
    );
  }
}

function StorySceneCompletionReviewStepEditor({
  activeSectionId,
  checkpoints,
  error,
  expandedMemoryGroups,
  isApplying,
  isLoadingCheckpoints,
  onActiveSectionChange,
  onExpandedMemoryGroupsChange,
  onApplyStep,
  onApproveCheckpoint,
  onCancel,
  onExcludeCheckpoint,
  onFinalize,
  onRegenerateCheckpoint,
  onRegenerateSceneSummary,
  onRegenerateMemoryReflection,
  onRegenerateCanonFact,
  onRegenerateStoryline,
  onRegenerateDurable,
  onUpdateCheckpoint,
  review,
}: {
  readonly activeSectionId: CompletionReviewSectionId;
  readonly checkpoints: readonly StorySceneCheckpoint[];
  readonly error: UserFacingError | null;
  readonly expandedMemoryGroups: Record<string, boolean>;
  readonly isApplying: boolean;
  readonly isLoadingCheckpoints: boolean;
  readonly onActiveSectionChange: (id: CompletionReviewSectionId) => void;
  readonly onExpandedMemoryGroupsChange: (groups: Record<string, boolean>) => void;
  readonly onApplyStep: (
    step: CompletionReviewStep,
    payload: StorySceneCompletionReviewApplyPayload,
  ) => void;
  readonly onApproveCheckpoint: (checkpointId: string) => void;
  readonly onCancel: () => void;
  readonly onExcludeCheckpoint: (checkpointId: string) => void;
  readonly onFinalize: () => void;
  readonly onRegenerateCheckpoint: (checkpointId: string, instructions: string) => void;
  readonly onRegenerateSceneSummary: (instructions: string) => void;
  readonly onRegenerateMemoryReflection: (reflectionId: string, instructions: string) => void;
  readonly onRegenerateCanonFact: (canonFactId: string, instructions: string) => void;
  readonly onRegenerateStoryline: (storylineId: string, instructions: string) => void;
  readonly onRegenerateDurable: (
    channel: StoryDurableReviewChannel,
    id: string,
    instructions: string,
  ) => void;
  readonly onUpdateCheckpoint: (checkpointId: string, content: string) => void;
  readonly review: CompletionReview;
}): JSX.Element {
  const [draft, setDraft] = useState(() => createCompletionReviewDraft(review));
  const durableChannelGroups = useMemo(() => buildStoryDurableChannelGroups(review), [review]);
  const [activeDurableChannel, setActiveDurableChannel] = useState<StoryDurableReviewChannel | null>(
    null,
  );
  const resolvedDurableChannel =
    durableChannelGroups.find((group) => group.channel === activeDurableChannel)?.channel ??
    durableChannelGroups[0]?.channel ??
    null;
  const [checkpointDrafts, setCheckpointDrafts] = useState(() =>
    createCheckpointDrafts(checkpoints),
  );
  const [summaryInstructions, setSummaryInstructions] = useState('');
  const [memoryReflectionInstructions, setMemoryReflectionInstructions] =
    useState<MemoryReflectionInstructionDrafts>({});
  const [canonFactInstructions, setCanonFactInstructions] = useState<Record<string, string>>({});
  const [storylineInstructions, setStorylineInstructions] = useState<Record<string, string>>({});
  const [durableInstructions, setDurableInstructions] = useState<Record<string, string>>({});
  const sections = useMemo(() => buildCompletionReviewSections(review), [review]);
  const activeSection = sections.some((section) => section.id === activeSectionId)
    ? activeSectionId
    : (sections[0]?.id ?? 'scene-summary');
  const hasCheckpointDraftChanges = hasAnyCheckpointDraftChanges(checkpoints, checkpointDrafts);
  const sceneSummaryApplied = review.sceneSummary.appliedStoryEventId !== undefined;
  const canRegenerateSummary = !sceneSummaryApplied && !hasCheckpointDraftChanges;
  const hasMemoryReflections = review.memoryReflections.length > 0;
  const canFinalize =
    !hasIncompleteApprovedItems(review) &&
    !hasAnyDraftChanges(review, draft) &&
    !hasCheckpointDraftChanges;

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

  function updateMemoryReflection(
    id: string,
    update: Partial<CompletionReviewDraft['memoryReflections'][number]>,
  ) {
    setDraft({
      ...draft,
      memoryReflections: draft.memoryReflections.map((item) =>
        item.id === id ? { ...item, ...update } : item,
      ),
    });
  }

  function updateMemoryReflectionResult(
    id: string,
    update: Partial<CompletionReviewDraftMemoryReflectionResult>,
  ) {
    setDraft({
      ...draft,
      memoryReflections: draft.memoryReflections.map((item) => {
        if (item.id !== id) {
          return item;
        }

        const currentResult = item.result ?? {
          content: '',
          pinned: false,
          priority: 0,
          type: 'note',
        };

        return {
          ...item,
          result: {
            ...currentResult,
            ...update,
          },
        };
      }),
    });
  }

  function updateMemoryReflectionExistingMemory(
    reflectionId: string,
    memoryId: string,
    selectedForSupersede: boolean,
  ) {
    setDraft({
      ...draft,
      memoryReflections: draft.memoryReflections.map((item) =>
        item.id === reflectionId
          ? {
              ...item,
              existingMemory: item.existingMemory?.map((memory) =>
                memory.id === memoryId ? { ...memory, selectedForSupersede } : memory,
              ),
            }
          : item,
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

  function updateCanonFact(id: string, update: Partial<CompletionReviewCanonFactDraft>) {
    setDraft({
      ...draft,
      canonFacts: draft.canonFacts.map((item) =>
        item.id === id ? { ...item, ...update } : item,
      ),
    });
  }

  function updateCanonFactResult(
    id: string,
    key: keyof StoryCompletionCanonFactResult,
    value: string,
  ) {
    setDraft({
      ...draft,
      canonFacts: draft.canonFacts.map((item) =>
        item.id === id ? { ...item, result: { ...item.result, [key]: value } } : item,
      ),
    });
  }

  function updateStoryline(id: string, update: Partial<CompletionReviewStorylineDraft>) {
    setDraft({
      ...draft,
      storylineUpdates: draft.storylineUpdates.map((item) =>
        item.id === id ? { ...item, ...update } : item,
      ),
    });
  }

  function updateStorylineResult(
    id: string,
    key: keyof StoryCompletionStorylineResult,
    value: string,
  ) {
    setDraft({
      ...draft,
      storylineUpdates: draft.storylineUpdates.map((item) =>
        item.id === id ? { ...item, result: { ...item.result, [key]: value } } : item,
      ),
    });
  }

  function updateCanonFactInstructions(id: string, instructions: string) {
    setCanonFactInstructions({ ...canonFactInstructions, [id]: instructions });
  }

  function updateStorylineInstructions(id: string, instructions: string) {
    setStorylineInstructions({ ...storylineInstructions, [id]: instructions });
  }

  function updateDurableDecision(
    channel: CompletionReviewDurableChannel,
    id: string,
    decision: CompletionReviewDecision,
  ) {
    setDraft({
      ...draft,
      [channel]: draft[channel].map((item) => (item.id === id ? { ...item, decision } : item)),
    });
  }

  function updateCheckpointDraft(id: string, update: Partial<CheckpointDraft>) {
    setCheckpointDrafts({
      ...checkpointDrafts,
      [id]: {
        content: checkpointDrafts[id]?.content ?? '',
        instructions: checkpointDrafts[id]?.instructions ?? '',
        ...update,
      },
    });
  }

  function updateMemoryReflectionInstructions(id: string, instructions: string) {
    setMemoryReflectionInstructions({
      ...memoryReflectionInstructions,
      [id]: instructions,
    });
  }

  return (
    <div className={styles.stepEditor}>
      {error ? <p className={styles.error}>{error.message}</p> : null}
      {review.codexExtractionIssues.length > 0 ? (
        <StatusChip dotLabel="Извлечение кодекса" tone="warning">
          Извлечение не выполнено: {formatCodexExtractionIssues(review.codexExtractionIssues)}
        </StatusChip>
      ) : null}
      <Tabs
        activeId={activeSection}
        ariaLabel="Разделы завершения сцены"
        className={styles.tabs ?? ''}
        items={sections.map((section) => ({
          id: section.id,
          label: section.title,
          badge: `${section.approvedCount}/${section.totalCount}`,
        }))}
        onChange={(id) => onActiveSectionChange(id as CompletionReviewSectionId)}
      />
      <div
        aria-labelledby={`tab-${activeSection}`}
        className={styles.stepGrid}
        id={tabPanelId(activeSection)}
        role="tabpanel"
      >
        {activeSection === 'scene-summary' ? (
          <>
            <CheckpointReviewSection
              checkpoints={checkpoints}
              disabled={isApplying}
              drafts={checkpointDrafts}
              isLoading={isLoadingCheckpoints}
              onApprove={onApproveCheckpoint}
              onContentChange={(checkpointId, content) =>
                updateCheckpointDraft(checkpointId, { content })
              }
              onExclude={onExcludeCheckpoint}
              onInstructionsChange={(checkpointId, instructions) =>
                updateCheckpointDraft(checkpointId, { instructions })
              }
              onRegenerate={(checkpointId) =>
                onRegenerateCheckpoint(
                  checkpointId,
                  checkpointDrafts[checkpointId]?.instructions ?? '',
                )
              }
              onSave={(checkpointId) =>
                onUpdateCheckpoint(checkpointId, checkpointDrafts[checkpointId]?.content ?? '')
              }
            />

            <StepSection
              actionLabel="Сохранить итог"
              disabled={isApplying}
              isComplete={isSceneSummaryComplete(review, draft)}
              onApply={() => onApplyStep('scene-summary', { sceneSummary: draft.sceneSummary })}
              statusLabel={getSceneSummaryStatus(review, draft)}
              title="Итог сцены"
            >
              <div className={styles.regenerateBox}>
                <label className={styles.fieldLabel}>
                  <span>Инструкция для перегенерации</span>
                  <textarea
                    aria-label="Инструкция для итога сцены"
                    className={`${styles.textarea} ${styles.instructionTextarea}`}
                    disabled={isApplying || sceneSummaryApplied}
                    onChange={(event) => setSummaryInstructions(event.currentTarget.value)}
                    placeholder="Например: коротко, без пересказа по ходам, подчеркни состояние отношений."
                    value={summaryInstructions}
                  />
                </label>
                <p className={styles.hint}>
                  Совет: если черновик итога собран из сводок чекпоинтов, проверьте их выше и
                  перегенерируйте итог перед утверждением.
                </p>
                <div className={styles.inlineActions}>
                  <Button
                    disabled={isApplying || !canRegenerateSummary}
                    onClick={() => onRegenerateSceneSummary(summaryInstructions)}
                    variant="secondary"
                  >
                    <RefreshCw aria-hidden="true" size={16} />
                    Перегенерировать итог
                  </Button>
                  {hasCheckpointDraftChanges ? (
                    <span className={styles.hint}>
                      Сначала сохраните правки сводок чекпоинтов.
                    </span>
                  ) : null}
                </div>
              </div>
              <ReviewItem
                checked={draft.sceneSummary.decision === 'approved'}
                disabled={isApplying || sceneSummaryApplied}
                label="Утвердить итог сцены"
                meta={['Тип: итог сцены', 'Владелец: сцена']}
                onCheckedChange={(decision) => updateSceneSummary({ decision })}
                onTextChange={(text) => updateSceneSummary({ text })}
                textAreaLabel="Итог сцены"
                value={draft.sceneSummary.text}
              />
            </StepSection>
          </>
        ) : null}

        {activeSection === 'memory-promotions' ? (
        <StepSection
          actionLabel="Применить память"
          disabled={
            isApplying ||
            (hasMemoryReflections
              ? draft.memoryReflections.length === 0
              : draft.memoryPromotions.length === 0)
          }
          isComplete={isMemoryComplete(review, draft)}
          onApply={() =>
            hasMemoryReflections
              ? onApplyStep('memory-reflections', { memoryReflections: draft.memoryReflections })
              : onApplyStep('memory-promotions', { memoryPromotions: draft.memoryPromotions })
          }
          statusLabel={getMemoryStatus(review, draft)}
          title={hasMemoryReflections ? 'Рефлексия памяти' : 'Память проекта'}
        >
          {hasMemoryReflections ? (
            <MemoryReflectionReviewItems
              disabled={isApplying}
              draft={draft.memoryReflections}
              expandedGroups={expandedMemoryGroups}
              onActionChange={(id, action) => updateMemoryReflection(id, { action })}
              onDecisionChange={(id, decision) => updateMemoryReflection(id, { decision })}
              onExistingSupersedeChange={(
                reflectionId,
                memoryId,
                selectedForSupersede,
              ) =>
                updateMemoryReflectionExistingMemory(
                  reflectionId,
                  memoryId,
                  selectedForSupersede,
                )
              }
              onExpandedGroupsChange={onExpandedMemoryGroupsChange}
              onResultContentChange={(id, content) =>
                updateMemoryReflectionResult(id, { content })
              }
              instructions={memoryReflectionInstructions}
              onInstructionsChange={updateMemoryReflectionInstructions}
              onRegenerate={(id) =>
                onRegenerateMemoryReflection(id, memoryReflectionInstructions[id] ?? '')
              }
              review={review}
            />
          ) : draft.memoryPromotions.length === 0 ? (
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
                    `От лица: ${formatCompletionMemorySubject(source?.subject)}`,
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
        ) : null}

        {activeSection === 'canon' ? (
          <>
            <StepSection
              actionLabel="Применить канон"
              disabled={isApplying || draft.canonEvents.length === 0}
              isComplete={isCanonComplete(review, draft)}
              onApply={() => onApplyStep('canon-events', { canonEvents: draft.canonEvents })}
              statusLabel={getCanonStatus(review, draft)}
              title="События канона"
            >
              {draft.canonEvents.length === 0 ? (
                <p className={styles.quiet}>
                  Событий канона нет — это нормально: таймлайн канона наполняется в основном из
                  итога сцены, а не по ходам.
                </p>
              ) : (
                draft.canonEvents.map((item) => {
                  const source = review.canonEvents.find((entry) => entry.id === item.id);
                  const applied = source?.appliedStoryEventId !== undefined;
                  // Охват знания события (0049). `null` в пакете = «охват не задан» (ревью собрано до
                  // модели знания событий) — на применении сервер выведет его из состава сцены,
                  // поэтому в UI это тоже «только участники сцены». Мирознаемым событие делает лишь
                  // явный `{all:true}`. Возврат тумблера из «весь мир» восстанавливает исходное
                  // значение пакета, а не выдуманный набор держателей.
                  const scopedReach = source?.reachJson?.all === true ? null : (source?.reachJson ?? null);
                  const isWorldKnown = item.reachJson?.all === true;

                  return (
                    <ReviewItem
                      checked={item.decision === 'approved'}
                      disabled={isApplying || applied}
                      footer={
                        <label className={styles.fieldLabel}>
                          Кто узнает о событии
                          <select
                            className={styles.select}
                            disabled={isApplying || applied}
                            onChange={(event) =>
                              updateCanonEvent(item.id, {
                                reachJson:
                                  event.currentTarget.value === 'world'
                                    ? { all: true, holders: [] }
                                    : scopedReach,
                              })
                            }
                            value={isWorldKnown ? 'world' : 'scene'}
                          >
                            <option value="scene">Только участники сцены</option>
                            <option value="world">Весь мир</option>
                          </select>
                        </label>
                      }
                      key={item.id}
                      label="Событие канона"
                      meta={[
                        'Владелец: история',
                        `Сцена: ${item.sceneKey ?? 'не указана'}`,
                        formatCanonEventReachMeta(item.reachJson),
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
              actionLabel="Применить факты канона"
              disabled={isApplying || draft.canonFacts.length === 0}
              isComplete={isCanonFactsComplete(review, draft)}
              onApply={() => onApplyStep('canon-facts', { canonFacts: draft.canonFacts })}
              statusLabel={getCanonFactsStatus(review, draft)}
              title="Факты канона"
            >
              <StoryCompletionCodexReviewItems
                disabled={isApplying}
                emptyLabel="Нет предложений фактов канона."
                fields={canonFactFieldDefinitions}
                instructionPlaceholder="Например: сформулируй факт точнее и добавь, на что он влияет."
                instructions={canonFactInstructions}
                itemNoun="факт канона"
                items={buildCanonFactRenderItems(draft.canonFacts, review.canonFacts)}
                onActionChange={(id, action) => updateCanonFact(id, { action })}
                onDecisionChange={(id, decision) => updateCanonFact(id, { decision })}
                onFieldChange={(id, key, value) =>
                  updateCanonFactResult(id, key as keyof StoryCompletionCanonFactResult, value)
                }
                onInstructionsChange={updateCanonFactInstructions}
                onRegenerate={(id) => onRegenerateCanonFact(id, canonFactInstructions[id] ?? '')}
              />
            </StepSection>
          </>
        ) : null}

        {activeSection === 'storylines' ? (
        <StepSection
          actionLabel="Применить сюжетные линии"
          disabled={isApplying || draft.storylineUpdates.length === 0}
          isComplete={isStorylinesComplete(review, draft)}
          onApply={() => onApplyStep('storylines', { storylineUpdates: draft.storylineUpdates })}
          statusLabel={getStorylinesStatus(review, draft)}
          title="Сюжетные линии"
        >
          <StatusChip dotLabel="Канон" tone="info">
            Видно нарратору как канон
          </StatusChip>
          <p className={styles.quiet}>
            Одобренные сюжетные линии применяются как квест-сущности и добавляются в канонный
            контекст нарратора — он будет их учитывать в последующих сценах.
          </p>
          <StoryCompletionCodexReviewItems
            disabled={isApplying}
            emptyLabel="Нет предложений сюжетных линий."
            fields={storylineFieldDefinitions}
            instructionPlaceholder="Например: сделай вопрос линии острее и опиши следующий бит."
            instructions={storylineInstructions}
            itemBadge="Видно нарратору как канон"
            itemNoun="сюжетную линию"
            items={buildStorylineRenderItems(draft.storylineUpdates, review.storylineUpdates)}
            onActionChange={(id, action) => updateStoryline(id, { action })}
            onDecisionChange={(id, decision) => updateStoryline(id, { decision })}
            onFieldChange={(id, key, value) =>
              updateStorylineResult(id, key as keyof StoryCompletionStorylineResult, value)
            }
            onInstructionsChange={updateStorylineInstructions}
            onRegenerate={(id) => onRegenerateStoryline(id, storylineInstructions[id] ?? '')}
          />
        </StepSection>
        ) : null}

        {activeSection === 'durable' && durableChannelGroups.length > 0 ? (
          <StepSection
            actionLabel="Записать в мир"
            disabled={isApplying}
            isComplete={isDurableComplete(review, draft)}
            onApply={() =>
              onApplyStep('durable', {
                relationChanges: draft.relationChanges,
                attributeChanges: draft.attributeChanges,
                beliefChanges: draft.beliefChanges,
                phantomChanges: draft.phantomChanges,
              })
            }
            statusLabel={getDurableStatus(review, draft)}
            title="Живой мир (durable)"
          >
            <Tabs
              activeId={resolvedDurableChannel ?? ''}
              ariaLabel="Каналы живого мира"
              className={styles.durableChannelTabs ?? ''}
              items={durableChannelGroups.map((group) => ({
                id: group.channel,
                label: group.label,
                badge: `${group.approvedCount}/${group.totalCount}`,
              }))}
              onChange={(id) => setActiveDurableChannel(id as StoryDurableReviewChannel)}
            />
            <div className={styles.durableGroup}>
              {(
                durableChannelGroups.find((group) => group.channel === resolvedDurableChannel)
                  ?.items ?? []
              ).map((item) => {
                const channelKey = durableChannelKey(item.channel);

                return (
                  <DurableReviewItem
                    checked={
                      findDurableDecision(draft[channelKey], item.id) === 'approved' &&
                      !item.skipped
                    }
                    detail={item.detail}
                    disabled={isApplying || item.applied || item.skipped}
                    instructions={durableInstructions[item.id] ?? ''}
                    key={item.id}
                    label={item.title}
                    meta={[
                      `Кто: ${item.entityLabel}`,
                      item.skipped ? 'без изменений' : item.applied ? 'записано' : '',
                    ]}
                    onCheckedChange={(decision) =>
                      updateDurableDecision(channelKey, item.id, decision)
                    }
                    onInstructionsChange={(value) =>
                      setDurableInstructions({ ...durableInstructions, [item.id]: value })
                    }
                    onRegenerate={() =>
                      onRegenerateDurable(item.channel, item.id, durableInstructions[item.id] ?? '')
                    }
                    {...(item.verdict === undefined ? {} : { verdict: item.verdict })}
                  />
                );
              })}
            </div>
          </StepSection>
        ) : null}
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

function CheckpointReviewSection({
  checkpoints,
  disabled,
  drafts,
  isLoading,
  onApprove,
  onContentChange,
  onExclude,
  onInstructionsChange,
  onRegenerate,
  onSave,
}: {
  readonly checkpoints: readonly StorySceneCheckpoint[];
  readonly disabled: boolean;
  readonly drafts: CheckpointDrafts;
  readonly isLoading: boolean;
  readonly onApprove: (checkpointId: string) => void;
  readonly onContentChange: (checkpointId: string, content: string) => void;
  readonly onExclude: (checkpointId: string) => void;
  readonly onInstructionsChange: (checkpointId: string, instructions: string) => void;
  readonly onRegenerate: (checkpointId: string) => void;
  readonly onSave: (checkpointId: string) => void;
}): JSX.Element {
  const pendingCount = checkpoints.filter(
    (checkpoint) =>
      !checkpoint.metadata.excludedFromCompletion &&
      checkpoint.metadata.reviewStatus !== 'approved',
  ).length;
  const statusLabel = isLoading
    ? 'Загружаем'
    : checkpoints.length === 0
      ? 'Нет сводок чекпоинтов'
      : pendingCount === 0
        ? 'Готовы'
        : `Проверьте: ${pendingCount}`;

  return (
    <section aria-label="Сводки чекпоинтов" className={styles.stepSection}>
      <header className={styles.stepHeader}>
        <div>
          <h2>Сводки чекпоинтов</h2>
          <span
            className={
              !isLoading && pendingCount === 0 ? styles.statusComplete : styles.statusPending
            }
          >
            {statusLabel}
          </span>
        </div>
      </header>
      <div className={styles.stepItems}>
        {isLoading ? <p className={styles.quiet}>Загружаем сводки чекпоинтов...</p> : null}
        {!isLoading && checkpoints.length === 0 ? (
          <p className={styles.quiet}>Сводок чекпоинтов пока нет.</p>
        ) : null}
        {checkpoints.map((checkpoint) => {
          const rangeLabel = formatSceneCheckpointRangeLabel(checkpoint);
          const draft = drafts[checkpoint.id] ?? {
            content: checkpoint.content,
            instructions: '',
          };
          const isExcluded = checkpoint.metadata.excludedFromCompletion;
          const hasDraftChanges = draft.content !== checkpoint.content;

          return (
            <article className={styles.reviewItem} key={checkpoint.id}>
              <div className={styles.reviewItemHeader}>
                <div className={styles.checkpointTitleRow}>
                  <h3>{rangeLabel}</h3>
                  <div className={styles.inlineActions}>
                    <Button
                      aria-label={`Сохранить чекпоинт ${rangeLabel}`}
                      disabled={disabled || !hasDraftChanges}
                      onClick={() => onSave(checkpoint.id)}
                      variant="secondary"
                    >
                      <Save aria-hidden="true" size={16} />
                      Сохранить
                    </Button>
                    <Button
                      aria-label={`Принять чекпоинт ${rangeLabel}`}
                      disabled={disabled || !isExcluded}
                      onClick={() => onApprove(checkpoint.id)}
                      variant="secondary"
                    >
                      <Check aria-hidden="true" size={16} />
                      Принять
                    </Button>
                    <Button
                      aria-label={`Исключить чекпоинт ${rangeLabel}`}
                      disabled={disabled || isExcluded}
                      onClick={() => onExclude(checkpoint.id)}
                      variant="secondary"
                    >
                      <XCircle aria-hidden="true" size={16} />
                      Исключить
                    </Button>
                  </div>
                </div>
                <div className={styles.metaList}>
                  <span>
                    Статус: {formatSceneCheckpointStatusLabel(checkpoint.metadata.reviewStatus)}
                  </span>
                  <span>{isExcluded ? 'Не входит в итог' : 'Входит в итог'}</span>
                  <span>Источник: {formatCheckpointSource(checkpoint)}</span>
                </div>
              </div>
              <textarea
                aria-label={`Текст чекпоинта ${rangeLabel}`}
                className={styles.textarea}
                disabled={disabled}
                onChange={(event) => onContentChange(checkpoint.id, event.currentTarget.value)}
                value={draft.content}
              />
              <label className={styles.fieldLabel}>
                <span>Инструкция для перегенерации чекпоинта</span>
                <textarea
                  aria-label={`Инструкция для чекпоинта ${rangeLabel}`}
                  className={`${styles.textarea} ${styles.instructionTextarea}`}
                  disabled={disabled}
                  onChange={(event) =>
                    onInstructionsChange(checkpoint.id, event.currentTarget.value)
                  }
                  placeholder="Например: уточни, что Алина не злится, а пытается сохранить контроль."
                  value={draft.instructions}
                />
              </label>
              <div className={styles.inlineActions}>
                <Button
                  aria-label={`Перегенерировать чекпоинт ${rangeLabel}`}
                  disabled={disabled}
                  onClick={() => onRegenerate(checkpoint.id)}
                  variant="secondary"
                >
                  <RefreshCw aria-hidden="true" size={16} />
                  Перегенерировать
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

type MemoryReflectionFilter = 'all' | 'pending' | 'conflicts';

const memoryReflectionFilterOptions: readonly { id: MemoryReflectionFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'pending', label: 'Ожидают решения' },
  { id: 'conflicts', label: 'Конфликты' },
];

function matchesMemoryReflectionFilter(
  filter: MemoryReflectionFilter,
  source: CompletionReview['memoryReflections'][number],
): boolean {
  if (filter === 'conflicts') {
    return source.relation === 'conflict';
  }

  if (filter === 'pending') {
    return !isMemoryReflectionResolved(source);
  }

  return true;
}

function MemoryReflectionReviewItems({
  disabled,
  draft,
  expandedGroups,
  instructions,
  onActionChange,
  onDecisionChange,
  onExistingSupersedeChange,
  onExpandedGroupsChange,
  onInstructionsChange,
  onRegenerate,
  onResultContentChange,
  review,
}: {
  readonly disabled: boolean;
  readonly draft: CompletionReviewDraft['memoryReflections'];
  readonly expandedGroups: Record<string, boolean>;
  readonly instructions: MemoryReflectionInstructionDrafts;
  readonly onActionChange: (id: string, action: CompletionReviewMemoryReflectionAction) => void;
  readonly onDecisionChange: (id: string, decision: CompletionReviewDecision) => void;
  readonly onExistingSupersedeChange: (
    reflectionId: string,
    memoryId: string,
    selectedForSupersede: boolean,
  ) => void;
  readonly onExpandedGroupsChange: (groups: Record<string, boolean>) => void;
  readonly onInstructionsChange: (id: string, instructions: string) => void;
  readonly onRegenerate: (id: string) => void;
  readonly onResultContentChange: (id: string, content: string) => void;
  readonly review: CompletionReview;
}): JSX.Element {
  const [filter, setFilter] = useState<MemoryReflectionFilter>('all');
  const candidatePromotionById = new Map(
    review.memoryPromotions.map((promotion) => [promotion.id, promotion]),
  );

  if (draft.length === 0) {
    return <p className={styles.quiet}>Нет рефлексий памяти.</p>;
  }

  const renderItems = draft
    .map((item, index): MemoryReflectionRenderItem | null => {
      const source = review.memoryReflections.find((reflection) => reflection.id === item.id);

      return source === undefined ? null : { draft: item, index, source };
    })
    .filter((item): item is MemoryReflectionRenderItem => item !== null)
    .filter((item) => matchesMemoryReflectionFilter(filter, item.source));
  const subjectGroups = groupMemoryReflectionRenderItems(renderItems);

  function toggleGroup(key: string): void {
    onExpandedGroupsChange({ ...expandedGroups, [key]: !expandedGroups[key] });
  }

  return (
    <>
      <div className={styles.memoryReflectionFilter} role="group" aria-label="Фильтр рефлексий памяти">
        {memoryReflectionFilterOptions.map((option) => (
          <label className={styles.filterOption} key={option.id}>
            <input
              checked={filter === option.id}
              name="memory-reflection-filter"
              onChange={() => setFilter(option.id)}
              type="radio"
              value={option.id}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>

      {subjectGroups.length === 0 ? (
        <p className={styles.quiet}>Нет рефлексий памяти для выбранного фильтра.</p>
      ) : null}

      {subjectGroups.map((subjectGroup) => {
        const isExpanded = expandedGroups[subjectGroup.key] === true;
        const itemCount = subjectGroup.topicGroups.reduce(
          (sum, topicGroup) => sum + topicGroup.items.length,
          0,
        );

        return (
          <section
            aria-label={`От лица: ${subjectGroup.label}`}
            className={styles.memoryReflectionSubjectGroup}
            key={subjectGroup.key}
          >
            <button
              aria-expanded={isExpanded}
              className={styles.memoryReflectionGroupToggle}
              onClick={() => toggleGroup(subjectGroup.key)}
              type="button"
            >
              <ChevronDown
                aria-hidden="true"
                className={isExpanded ? styles.chevronExpanded : styles.chevronCollapsed}
                size={16}
              />
              <h3>От лица: {subjectGroup.label}</h3>
              <span className={styles.memoryReflectionGroupCount}>{itemCount}</span>
            </button>
            {!isExpanded ? null : (
              <>
                {subjectGroup.topicGroups.map((topicGroup) => (
                  <section
                    aria-label={`Тема: ${topicGroup.label}`}
                    className={styles.memoryReflectionTopicGroup}
                    key={topicGroup.key}
                  >
                    <h4>Тема: {topicGroup.label}</h4>
                    {topicGroup.items.map(({ draft: item, index, source }) => (
                      <MemoryReflectionItem
                        candidatePromotionById={candidatePromotionById}
                        disabled={disabled}
                        index={index}
                        instructions={instructions}
                        item={item}
                        key={item.id}
                        onActionChange={onActionChange}
                        onDecisionChange={onDecisionChange}
                        onExistingSupersedeChange={onExistingSupersedeChange}
                        onInstructionsChange={onInstructionsChange}
                        onRegenerate={onRegenerate}
                        onResultContentChange={onResultContentChange}
                        source={source}
                      />
                    ))}
                  </section>
                ))}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}

function MemoryReflectionItem({
  candidatePromotionById,
  disabled,
  index,
  instructions,
  item,
  onActionChange,
  onDecisionChange,
  onExistingSupersedeChange,
  onInstructionsChange,
  onRegenerate,
  onResultContentChange,
  source,
}: {
  readonly candidatePromotionById: Map<string, CompletionReview['memoryPromotions'][number]>;
  readonly disabled: boolean;
  readonly index: number;
  readonly instructions: MemoryReflectionInstructionDrafts;
  readonly item: CompletionReviewDraft['memoryReflections'][number];
  readonly onActionChange: (id: string, action: CompletionReviewMemoryReflectionAction) => void;
  readonly onDecisionChange: (id: string, decision: CompletionReviewDecision) => void;
  readonly onExistingSupersedeChange: (
    reflectionId: string,
    memoryId: string,
    selectedForSupersede: boolean,
  ) => void;
  readonly onInstructionsChange: (id: string, instructions: string) => void;
  readonly onRegenerate: (id: string) => void;
  readonly onResultContentChange: (id: string, content: string) => void;
  readonly source: CompletionReview['memoryReflections'][number];
}): JSX.Element {
  const action = item.action ?? source.action;
  const result = item.result ?? source.result;
  const existingMemory = item.existingMemory ?? source.existingMemory;
  const applied = isMemoryReflectionResolved(source);
  const controlLabel = formatMemoryReflectionControlLabel(source, index);

  return (
    <article className={styles.reviewItem}>
      <div className={styles.reviewItemHeader}>
        <label className={styles.checkboxLabel}>
          <input
            checked={item.decision === 'approved'}
            disabled={disabled || applied}
            onChange={(event) =>
              onDecisionChange(item.id, event.currentTarget.checked ? 'approved' : 'rejected')
            }
            type="checkbox"
          />
          <span>Утвердить рефлексию памяти: {controlLabel}</span>
        </label>
        <div className={styles.metaList}>
          <span>От лица: {formatCompletionMemorySubject(source.subject)}</span>
          <span>Тема: {source.topic}</span>
          <span>Связь: {formatMemoryReflectionRelation(source.relation)}</span>
          <span>Действие: {formatMemoryReflectionAction(action)}</span>
          <span>Результат: {formatCompletionMemoryType(result.type)}</span>
        </div>
      </div>

      <div className={styles.reflectionControls}>
        <label className={styles.fieldLabel}>
          <span>Действие</span>
          <select
            aria-label={`Действие памяти: ${controlLabel}`}
            className={styles.select}
            disabled={disabled || applied}
            onChange={(event) =>
              onActionChange(
                item.id,
                event.currentTarget.value as CompletionReviewMemoryReflectionAction,
              )
            }
            value={action}
          >
            {memoryReflectionActions.map((reflectionAction) => (
              <option key={reflectionAction} value={reflectionAction}>
                {formatMemoryReflectionAction(reflectionAction)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.fieldLabel}>
          <span>Консолидированный результат</span>
          <textarea
            aria-label={`Итоговая память: ${controlLabel}`}
            className={styles.textarea}
            disabled={disabled || applied}
            onChange={(event) => onResultContentChange(item.id, event.currentTarget.value)}
            value={result.content}
          />
        </label>
        <label className={styles.fieldLabel}>
          <span>Инструкция для перегенерации</span>
          <textarea
            aria-label={`Инструкция для рефлексии памяти: ${controlLabel}`}
            className={`${styles.textarea} ${styles.instructionTextarea}`}
            disabled={disabled || applied}
            onChange={(event) => onInstructionsChange(item.id, event.currentTarget.value)}
            placeholder="Например: объедини мягче, сохрани только устойчивое изменение."
            value={instructions[item.id] ?? ''}
          />
        </label>
        <div className={styles.inlineActions}>
          <Button
            aria-label={`Перегенерировать рефлексию памяти: ${controlLabel}`}
            disabled={disabled || applied}
            onClick={() => onRegenerate(item.id)}
            variant="secondary"
          >
            <RefreshCw aria-hidden="true" size={16} />
            Перегенерировать с указаниями
          </Button>
        </div>
      </div>

      <div className={styles.memoryReflectionGrid}>
        <section className={styles.memoryReflectionBlock}>
          <h5>Существующая память</h5>
          {existingMemory.length === 0 ? (
            <p className={styles.quiet}>Совпадений в памяти нет.</p>
          ) : (
            <div className={styles.memoryRows}>
              {existingMemory.map((memory) => (
                <label className={styles.existingMemoryRow} key={memory.id}>
                  <input
                    aria-label={`Заместить существующую память для ${controlLabel}: ${memory.content}`}
                    checked={memory.selectedForSupersede}
                    disabled={disabled || applied}
                    onChange={(event) =>
                      onExistingSupersedeChange(item.id, memory.id, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{formatCompletionMemoryType(memory.type)}</strong>
                    {memory.content}
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>

        <section className={styles.memoryReflectionBlock}>
          <h5>Из сцены</h5>
          {source.candidatePromotionIds.length === 0 ? (
            <p className={styles.quiet}>Кандидаты сцены не привязаны.</p>
          ) : (
            <div className={styles.memoryRows}>
              {source.candidatePromotionIds.map((candidateId) => {
                const candidate = candidatePromotionById.get(candidateId);

                return (
                  <div className={styles.candidateMemoryRow} key={candidateId}>
                    {candidate === undefined ? (
                      <>
                        <span>Технический код: {candidateId}</span>
                        <p>Текст кандидата недоступен.</p>
                      </>
                    ) : (
                      <p>{candidate.content}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </article>
  );
}

function groupMemoryReflectionRenderItems(
  items: readonly MemoryReflectionRenderItem[],
): readonly MemoryReflectionSubjectGroup[] {
  const subjectGroups: MemoryReflectionSubjectGroup[] = [];

  for (const item of items) {
    const subjectLabel = formatCompletionMemorySubject(item.source.subject);
    const subjectKey = `${item.source.subject.kind}:${item.source.subject.entityId ?? subjectLabel}`;
    let subjectGroup = subjectGroups.find((group) => group.key === subjectKey);

    if (subjectGroup === undefined) {
      subjectGroup = {
        key: subjectKey,
        label: subjectLabel,
        topicGroups: [],
      };
      subjectGroups.push(subjectGroup);
    }

    const topicKey = item.source.topic;
    let topicGroup = subjectGroup.topicGroups.find((group) => group.key === topicKey);

    if (topicGroup === undefined) {
      topicGroup = {
        key: topicKey,
        label: item.source.topic,
        items: [],
      };
      subjectGroup.topicGroups = [...subjectGroup.topicGroups, topicGroup];
    }

    topicGroup.items = [...topicGroup.items, item];
  }

  return subjectGroups;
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
    <section aria-label={title} className={styles.stepSection}>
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

/**
 * Подпись охвата знания события канона (0049). `{all:true}` — мирознаемое; суженный охват показываем
 * с числом держателей; `null`/отсутствие — «охват не задан», сервер выведет его из состава сцены на
 * применении, поэтому числа тут ещё нет.
 */
function formatCanonEventReachMeta(
  reachJson:
    | { readonly all: boolean; readonly holders?: readonly string[] | undefined }
    | null
    | undefined,
): string {
  if (reachJson?.all === true) {
    return 'Знают: все';
  }

  const holderCount = reachJson?.holders?.length;

  return holderCount === undefined
    ? 'Знают: участники сцены'
    : `Знают: участники сцены (${holderCount})`;
}

function ReviewItem({
  checked,
  disabled,
  footer,
  label,
  meta,
  onCheckedChange,
  onTextChange,
  textAreaLabel,
  value,
}: {
  readonly checked: boolean;
  readonly disabled: boolean;
  // Доп. контрол под текстом пункта (у события канона — тумблер охвата знания). Не задан — нет блока.
  readonly footer?: JSX.Element;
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
      {footer ?? null}
    </article>
  );
}

function DurableReviewItem({
  checked,
  detail,
  disabled,
  instructions,
  label,
  meta,
  onCheckedChange,
  onInstructionsChange,
  onRegenerate,
  verdict,
}: {
  readonly checked: boolean;
  readonly detail: string;
  readonly disabled: boolean;
  readonly instructions: string;
  readonly label: string;
  readonly meta: readonly string[];
  readonly onCheckedChange: (decision: CompletionReviewDecision) => void;
  readonly onInstructionsChange: (value: string) => void;
  readonly onRegenerate: () => void;
  readonly verdict?: StoryDurableVerdict;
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
          {meta
            .filter((item) => item.length > 0)
            .map((item) => (
              <span key={item}>{item}</span>
            ))}
        </div>
        {verdict === undefined ? null : (
          <StatusChip dotLabel={durableVerdictLabel(verdict)} tone={durableVerdictTone(verdict)}>
            {durableVerdictLabel(verdict)}
          </StatusChip>
        )}
      </div>
      <p className={styles.durableDetail}>{detail}</p>
      <label className={styles.fieldLabel}>
        <span>Инструкция для перегенерации</span>
        <textarea
          aria-label={`Инструкция для записи живого мира: ${label}`}
          className={`${styles.textarea} ${styles.instructionTextarea}`}
          disabled={disabled}
          onChange={(event) => onInstructionsChange(event.currentTarget.value)}
          placeholder="Например: смягчи формулировку, оставь только устойчивое изменение."
          value={instructions}
        />
      </label>
      <div className={styles.inlineActions}>
        <Button
          aria-label={`Перегенерировать запись живого мира: ${label}`}
          disabled={disabled}
          onClick={onRegenerate}
          variant="secondary"
        >
          <RefreshCw aria-hidden="true" size={16} />
          Перегенерировать с указаниями
        </Button>
      </div>
    </article>
  );
}

function durableVerdictLabel(verdict: StoryDurableVerdict): string {
  if (verdict === 'correct') {
    return 'верно';
  }

  if (verdict === 'partial') {
    return 'частично';
  }

  return 'неверно';
}

function durableVerdictTone(verdict: StoryDurableVerdict): 'success' | 'warning' | 'danger' {
  if (verdict === 'correct') {
    return 'success';
  }

  if (verdict === 'partial') {
    return 'warning';
  }

  return 'danger';
}

function durableChannelKey(channel: StoryDurableReviewChannel): CompletionReviewDurableChannel {
  if (channel === 'attribute') {
    return 'attributeChanges';
  }

  if (channel === 'relation') {
    return 'relationChanges';
  }

  if (channel === 'phantom') {
    return 'phantomChanges';
  }

  return 'beliefChanges';
}

function findDurableDecision(
  items: readonly CompletionReviewDurableDecision[],
  id: string,
): CompletionReviewDecision | undefined {
  return items.find((item) => item.id === id)?.decision;
}

function countDurablePending(review: CompletionReview, draft: CompletionReviewDraft): number {
  const relation = (review.relationChanges ?? []).filter(
    (item) =>
      item.action !== 'skip' &&
      item.appliedRelationId === undefined &&
      findDurableDecision(draft.relationChanges, item.id) === 'approved',
  ).length;
  const attribute = (review.attributeChanges ?? []).filter(
    (item) =>
      item.action !== 'skip' &&
      item.appliedEntityId === undefined &&
      findDurableDecision(draft.attributeChanges, item.id) === 'approved',
  ).length;
  const belief = (review.beliefChanges ?? []).filter(
    (item) =>
      item.action !== 'skip' &&
      item.appliedStateId === undefined &&
      findDurableDecision(draft.beliefChanges, item.id) === 'approved',
  ).length;
  const phantom = (review.phantomChanges ?? []).filter(
    (item) =>
      item.action !== 'skip' &&
      item.appliedStateId === undefined &&
      findDurableDecision(draft.phantomChanges, item.id) === 'approved',
  ).length;

  return relation + attribute + belief + phantom;
}

function isDurableComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return countDurablePending(review, draft) === 0;
}

function getDurableStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  const pending = countDurablePending(review, draft);

  return pending === 0 ? 'Живой мир: всё записано' : `Живой мир: ${pending} ожидает записи`;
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
    memoryReflections: review.memoryReflections.map((item) => ({
      id: item.id,
      action: item.action,
      decision: item.decision,
      existingMemory: item.existingMemory.map((memory) => ({
        id: memory.id,
        content: memory.content,
        selectedForSupersede: memory.selectedForSupersede,
        subject: memory.subject,
        type: memory.type,
      })),
      result: {
        content: item.result.content,
        confidence: item.result.confidence,
        pinned: item.result.pinned,
        priority: item.result.priority,
        type: item.result.type,
      },
    })),
    canonEvents: review.canonEvents.map((item) => ({
      id: item.id,
      decision: item.decision,
      entityLinks: item.entityLinks,
      reachJson: item.reachJson,
      sceneKey: item.sceneKey,
      storyTime: item.storyTime,
      summary: item.summary,
    })),
    canonFacts: createCanonFactDrafts(review.canonFacts),
    storylineUpdates: createStorylineDrafts(review.storylineUpdates),
    relationChanges: (review.relationChanges ?? []).map((item) => ({
      id: item.id,
      decision: item.decision,
    })),
    attributeChanges: (review.attributeChanges ?? []).map((item) => ({
      id: item.id,
      decision: item.decision,
    })),
    beliefChanges: (review.beliefChanges ?? []).map((item) => ({
      id: item.id,
      decision: item.decision,
    })),
    phantomChanges: (review.phantomChanges ?? []).map((item) => ({
      id: item.id,
      decision: item.decision,
    })),
  };
}

function createCheckpointDrafts(checkpoints: readonly StorySceneCheckpoint[]): CheckpointDrafts {
  return Object.fromEntries(
    checkpoints.map((checkpoint) => [
      checkpoint.id,
      {
        content: checkpoint.content,
        instructions: '',
      },
    ]),
  );
}

function getCompletionReviewDraftKey(review: CompletionReview): string {
  return JSON.stringify({
    id: review.id,
    updatedAt: review.updatedAt,
    sceneSummary: review.sceneSummary.appliedStoryEventId ?? null,
    memory: review.memoryPromotions.map((item) => [item.id, item.appliedMemoryItemId ?? null]),
    memoryReflections: review.memoryReflections.map((item) => [
      item.id,
      item.appliedMemoryItemId ?? null,
      item.action,
      item.decision,
    ]),
    canon: review.canonEvents.map((item) => [item.id, item.appliedStoryEventId ?? null]),
    canonFacts: review.canonFacts.map((item) => [
      item.id,
      item.appliedEntityId ?? null,
      item.action,
      item.decision,
    ]),
    storylineUpdates: review.storylineUpdates.map((item) => [
      item.id,
      item.appliedEntityId ?? null,
      item.action,
      item.decision,
    ]),
    relationChanges: (review.relationChanges ?? []).map((item) => [
      item.id,
      item.appliedRelationId ?? null,
      item.decision,
    ]),
    attributeChanges: (review.attributeChanges ?? []).map((item) => [
      item.id,
      item.appliedEntityId ?? null,
      item.decision,
    ]),
    beliefChanges: (review.beliefChanges ?? []).map((item) => [
      item.id,
      item.appliedStateId ?? null,
      item.decision,
    ]),
    phantomChanges: (review.phantomChanges ?? []).map((item) => [
      item.id,
      item.appliedStateId ?? null,
      item.decision,
    ]),
    applied: review.applied,
  });
}

function getCheckpointDraftKey(checkpoints: readonly StorySceneCheckpoint[]): string {
  return checkpoints.map((checkpoint) => `${checkpoint.id}:${checkpoint.updatedAt}`).join('|');
}

function hasAnyCheckpointDraftChanges(
  checkpoints: readonly StorySceneCheckpoint[],
  drafts: CheckpointDrafts,
): boolean {
  return checkpoints.some((checkpoint) => drafts[checkpoint.id]?.content !== checkpoint.content);
}

function formatCheckpointSource(checkpoint: StorySceneCheckpoint): string {
  switch (checkpoint.metadata.source) {
    case 'background':
      return 'фон';
    case 'completion':
      return 'финальный хвост';
  }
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

function formatCompletionMemorySource(
  source: CompletionReview['memoryPromotions'][number]['source'],
) {
  switch (source) {
    case 'candidate':
      return 'кандидат памяти';
    case 'session-memory':
      return 'память сцены';
    case 'manual':
      return 'ручная запись';
  }
}

function formatCompletionMemorySubject(
  subject:
    | CompletionReview['memoryPromotions'][number]['subject']
    | CompletionReview['memoryReflections'][number]['subject']
    | undefined,
): string {
  return subject?.label ?? 'мир';
}

const memoryReflectionActions = [
  'create',
  'merge',
  'keep-both',
  'replace',
  'reject',
] as const satisfies readonly CompletionReviewMemoryReflectionAction[];

function formatMemoryReflectionControlLabel(
  reflection: CompletionReview['memoryReflections'][number],
  index: number,
): string {
  return `${formatCompletionMemorySubject(reflection.subject)}, ${reflection.topic}, рефлексия ${
    index + 1
  }`;
}

function formatMemoryReflectionRelation(
  relation: CompletionReview['memoryReflections'][number]['relation'],
): string {
  switch (relation) {
    case 'new':
      return 'новая память';
    case 'duplicate':
      return 'дубликат';
    case 'refinement':
      return 'уточнение';
    case 'evolution':
      return 'развитие';
    case 'replacement':
      return 'замена';
    case 'conflict':
      return 'конфликт';
  }
}

function formatMemoryReflectionAction(action: CompletionReviewMemoryReflectionAction): string {
  switch (action) {
    case 'create':
      return 'создать';
    case 'merge':
      return 'объединить';
    case 'keep-both':
      return 'оставить обе';
    case 'replace':
      return 'заменить';
    case 'reject':
      return 'не создавать';
  }
}

function isMemoryReflectionResolved(
  reflection: CompletionReview['memoryReflections'][number],
): boolean {
  return reflection.decision === 'rejected' || reflection.appliedMemoryItemId !== undefined;
}

function hasIncompleteApprovedItems(review: CompletionReview): boolean {
  const hasMemoryReflections = review.memoryReflections.length > 0;

  return (
    (review.sceneSummary.decision === 'approved' &&
      review.sceneSummary.appliedStoryEventId === undefined) ||
    (hasMemoryReflections
      ? review.memoryReflections.some(
          (item) => item.decision === 'approved' && !isMemoryReflectionResolved(item),
        )
      : review.memoryPromotions.some(
          (item) => item.decision === 'approved' && item.appliedMemoryItemId === undefined,
        )) ||
    review.canonEvents.some(
      (item) => item.decision === 'approved' && item.appliedStoryEventId === undefined,
    ) ||
    review.canonFacts.some(isCodexCandidateApplicable) ||
    review.storylineUpdates.some(isCodexCandidateApplicable) ||
    (review.relationChanges ?? []).some(
      (item) =>
        item.decision === 'approved' &&
        item.action !== 'skip' &&
        item.appliedRelationId === undefined,
    ) ||
    (review.attributeChanges ?? []).some(
      (item) =>
        item.decision === 'approved' && item.action !== 'skip' && item.appliedEntityId === undefined,
    ) ||
    (review.beliefChanges ?? []).some(
      (item) =>
        item.decision === 'approved' && item.action !== 'skip' && item.appliedStateId === undefined,
    ) ||
    (review.phantomChanges ?? []).some(
      (item) =>
        item.decision === 'approved' && item.action !== 'skip' && item.appliedStateId === undefined,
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
  if (review.memoryReflections.length > 0) {
    return (
      !hasMemoryDraftChanges(review, draft) &&
      review.memoryReflections.every((item) => isMemoryReflectionResolved(item))
    );
  }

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

  if (review.memoryReflections.length > 0) {
    return isMemoryComplete(review, draft) ? 'Память применена' : 'Ожидает применения';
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
  if (review.memoryReflections.length > 0) {
    return (
      JSON.stringify(createCompletionReviewDraft(review).memoryReflections) !==
      JSON.stringify(draft.memoryReflections)
    );
  }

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

function isCanonFactsComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return isCodexSectionComplete(review.canonFacts, hasCanonFactsDraftChanges(review, draft));
}

function isStorylinesComplete(review: CompletionReview, draft: CompletionReviewDraft): boolean {
  return isCodexSectionComplete(review.storylineUpdates, hasStorylinesDraftChanges(review, draft));
}

function getCanonFactsStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  return getCodexSectionStatus({
    items: review.canonFacts,
    hasDraftChanges: hasCanonFactsDraftChanges(review, draft),
    appliedLabel: 'Факты канона применены',
  });
}

function getStorylinesStatus(review: CompletionReview, draft: CompletionReviewDraft): string {
  return getCodexSectionStatus({
    items: review.storylineUpdates,
    hasDraftChanges: hasStorylinesDraftChanges(review, draft),
    appliedLabel: 'Сюжетные линии обновлены',
  });
}

function hasCanonFactsDraftChanges(
  review: CompletionReview,
  draft: CompletionReviewDraft,
): boolean {
  return (
    JSON.stringify(createCanonFactDrafts(review.canonFacts)) !== JSON.stringify(draft.canonFacts)
  );
}

function hasStorylinesDraftChanges(
  review: CompletionReview,
  draft: CompletionReviewDraft,
): boolean {
  return (
    JSON.stringify(createStorylineDrafts(review.storylineUpdates)) !==
    JSON.stringify(draft.storylineUpdates)
  );
}
