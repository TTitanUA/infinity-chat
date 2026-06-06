import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Brain,
  Bug,
  CheckCircle2,
  RefreshCw,
  Route,
  Send,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUiStore } from '@app/state';
import { formatContextPercent } from '@features/chat/chat-context-state-model';
import {
  flattenMessagePages,
  seedMessageWindow,
  upsertMessageIntoPages,
  type MessagePage,
  type MessagePagesData,
} from '@features/chat/chat-message-pages';
import {
  formatMessageTime,
  mergeChatStreamEvent,
  type ChatMessage,
} from '@features/chat/chat-message-model';
import { ContextUsageDialog } from '@features/chat/ContextUsageDialog';
import { isMessageTraceUiEnabled } from '@features/chat/message-trace-ui';
import { MessageTraceDialog } from '@features/chat/MessageTraceDialog';
import { memoryQueryKeys } from '@features/memory/memory-query-keys';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { IpcRequest, IpcResponse, StoryStreamEvent, UserFacingError } from '@shared/ipc';
import type { StoryCharacterAgentPsycheSignal } from '@shared/story-character-agents';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  Badge,
  Button,
  ComposerBase,
  EmptyState,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import {
  getSceneLengthSignals,
  getStoryCompletionReviewFromSession,
  getStoryAgenticDebug,
  getStoryCharacterAgentsDebug,
  getStoryChoiceGenerationDebug,
  getStoryChoicesFromMessage,
  getStoryMechanicsDebug,
  getStorySessionState,
  getStorySubjectiveProposalsDebug,
  type SceneLengthSignals,
  type StoryCharacterAgentsDebug,
  type StoryChoice,
  type StorySession,
  type StorySubjectiveProposalsDebug,
} from './story-session-model';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { StorySceneCompletionReviewDialog } from './StorySceneCompletionReviewDialog';
import { storyQueryKeys } from './story-query-keys';
import {
  filterSubjectiveInboxProposals,
  formatSubjectiveProposalApplyHintLabel,
  getSubjectiveProposalSourceFilterOptions,
  groupSubjectiveInboxProposals,
  type SubjectiveProposalSourceFilter,
} from './story-subjective-inbox-model';
import styles from './StorySessionScreen.module.css';

type StorySessionScreenProps = {
  readonly projectId: string;
  readonly session: StorySession;
  readonly sessionId: string;
};

type SendStoryActionInput = {
  readonly content: string;
  readonly selectedChoiceId?: string;
};
type SubjectiveProposalReviewAction = 'apply' | 'reject';
type SubjectiveProposalReviewInput = {
  readonly action: SubjectiveProposalReviewAction;
  readonly proposalId: string;
};
type PendingSubjectiveProposal = IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];
type PendingSubjectiveProposalsQueryKey = readonly [
  'storyRuntime',
  'pendingSubjectiveProposals',
  string,
  string,
];
type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;
type ScenePlayerRoleMode = 'character' | 'custom' | 'director' | 'observer';
type ScenePlayerRoleDraft = {
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: ScenePlayerRoleMode;
};

const sceneRoleModeOptions = [
  { id: 'observer', label: 'Наблюдатель' },
  { id: 'character', label: 'За персонажа' },
  { id: 'director', label: 'Режиссер' },
  { id: 'custom', label: 'Своя роль' },
] satisfies readonly { readonly id: ScenePlayerRoleMode; readonly label: string }[];

export function StorySessionScreen({
  projectId,
  session,
  sessionId,
}: StorySessionScreenProps): JSX.Element {
  const queryClient = useQueryClient();
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [sessionOverride, setSessionOverride] = useState<StorySession | null>(null);
  const [draft, setDraft] = useState('');
  const [completionReview, setCompletionReview] = useState<CompletionReview | null>(null);
  const [isCompletionDialogOpen, setIsCompletionDialogOpen] = useState(false);
  const [completionError, setCompletionError] = useState<UserFacingError | null>(null);
  const [isContextDialogOpen, setIsContextDialogOpen] = useState(false);
  const [isRoleDialogOpen, setIsRoleDialogOpen] = useState(false);
  const [roleDraft, setRoleDraft] = useState<ScenePlayerRoleDraft | null>(null);
  const [debugMessage, setDebugMessage] = useState<ChatMessage | null>(null);
  const [isSubjectiveProposalInboxOpen, setIsSubjectiveProposalInboxOpen] = useState(false);
  const [subjectiveProposalSourceFilter, setSubjectiveProposalSourceFilter] =
    useState<SubjectiveProposalSourceFilter>('all');
  const [subjectiveProposalError, setSubjectiveProposalError] = useState<UserFacingError | null>(
    null,
  );
  const [runtimeError, setRuntimeError] = useState<UserFacingError | null>(null);
  const [traceMessage, setTraceMessage] = useState<ChatMessage | null>(null);
  const queryKey = useMemo(() => storyQueryKeys.sessionMessagePages(sessionId), [sessionId]);
  const contextQueryKey = useMemo(
    () => storyQueryKeys.contextState(projectId, sessionId),
    [projectId, sessionId],
  );
  const pendingSubjectiveProposalsQueryKey = useMemo(
    () => getPendingSubjectiveProposalsQueryKey(projectId, sessionId),
    [projectId, sessionId],
  );
  const currentSession = sessionOverride?.id === session.id ? sessionOverride : session;
  const sessionState = useMemo(() => getStorySessionState(currentSession), [currentSession]);
  const storedCompletionReview = useMemo(
    () => getStoryCompletionReviewFromSession(currentSession),
    [currentSession],
  );
  const pendingCompletionReview =
    completionReview?.status === 'pending'
      ? completionReview
      : storedCompletionReview?.status === 'pending'
        ? storedCompletionReview
        : null;
  const isReadOnly = sessionState.isReadOnly;
  const messagesQuery = useInfiniteQuery<
    MessagePage,
    Error,
    MessagePagesData,
    typeof queryKey,
    number | undefined
  >({
    queryKey,
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) =>
      window.infinity.messages.listPage({
        sessionId,
        limit: 50,
        ...(pageParam === undefined ? {} : { beforeOrderIndex: pageParam }),
      }),
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMoreBefore && lastPage.pageInfo.oldestOrderIndex !== null
        ? lastPage.pageInfo.oldestOrderIndex
        : undefined,
  });
  const contextQuery = useQuery({
    queryKey: contextQueryKey,
    queryFn: () => window.infinity.storyRuntime.getContextState({ projectId, sessionId }),
  });
  const pendingSubjectiveProposalsQuery = useQuery({
    queryKey: pendingSubjectiveProposalsQueryKey,
    queryFn: () =>
      window.infinity.storyRuntime.listPendingSubjectiveProposals({
        projectId,
        sessionId,
      }),
  });
  const storyEntitiesQuery = useQuery({
    queryKey: ['storyCodex', 'entities', projectId, 'all'],
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId }),
  });
  const charactersQuery = useQuery({
    queryKey: ['story-session-role-characters', projectId],
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
  });
  const storyEntityLabelById = useMemo(
    () =>
      new Map(
        (storyEntitiesQuery.data ?? []).map((entity) => [
          entity.id,
          formatStoryEntityRef(entity),
        ] as const),
      ),
    [storyEntitiesQuery.data],
  );
  const messages = useMemo(() => flattenMessagePages(messagesQuery.data), [messagesQuery.data]);
  const playerRole = useMemo(() => getScenePlayerRole(currentSession), [currentSession]);
  const lengthSignals = useMemo(
    () => getSceneLengthSignals(messages, currentSession),
    [messages, currentSession],
  );
  const latestAssistantId =
    messages
      .filter((message) => message.role === 'assistant' && message.status === 'complete')
      .at(-1)?.id ?? null;
  const contextPercent = formatContextPercent(contextQuery.data);
  const isContextActionDisabled =
    contextQuery.isPending || contextQuery.isError || contextQuery.data === undefined;
  const contextActionLabel = contextQuery.isPending
    ? 'Контекст сцены: загрузка'
    : contextQuery.isError
      ? 'Контекст сцены: ошибка'
      : `Контекст сцены: ${contextPercent}%`;
  const pendingSubjectiveProposalCount = pendingSubjectiveProposalsQuery.data?.length ?? 0;
  const pendingSubjectiveProposalActionLabel = `Ревью психики: ${pendingSubjectiveProposalCount}`;
  const invalidateContextState = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: contextQueryKey });
  }, [contextQueryKey, queryClient]);
  const updateSessionCache = useCallback(
    (nextSession: StorySession): void => {
      setSessionOverride(nextSession);
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sessionId), nextSession);
    },
    [queryClient, sessionId],
  );

  const sendMutation = useMutation({
    mutationFn: (input: SendStoryActionInput) => {
      const payload: IpcRequest<'storyRuntime:sendTurn'> = {
        projectId,
        sessionId,
        content: input.content,
        ...(input.selectedChoiceId === undefined
          ? {}
          : { selectedChoiceId: input.selectedChoiceId }),
      };

      return window.infinity.storyRuntime.sendTurn(payload);
    },
    onError: (error) => {
      setRuntimeError(toUserFacingError(error, 'Не удалось отправить действие.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      setDraft('');
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertMessageIntoPages(
          upsertMessageIntoPages(current, result.userMessage),
          result.assistantMessage,
        ),
      );
    },
  });
  const choicesMutation = useMutation({
    mutationFn: (message: ChatMessage) =>
      window.infinity.storyRuntime.generateChoices({
        projectId,
        sessionId,
        assistantMessageId: message.id,
      }),
    onError: (error) => {
      setRuntimeError(toUserFacingError(error, 'Не удалось сгенерировать варианты.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      invalidateContextState();
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertMessageIntoPages(current, result.assistantMessage),
      );
    },
  });
  const completeMutation = useMutation({
    mutationFn: () => window.infinity.storyScenes.complete({ projectId, sessionId }),
    onError: (error) => {
      setRuntimeError(toUserFacingError(error, 'Не удалось завершить сцену.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      setCompletionError(null);
      setCompletionReview(result.review);
      setIsCompletionDialogOpen(true);
      updateSessionCache(result.session);
      invalidateContextState();
    },
  });
  const applyCompletionMutation = useMutation({
    mutationFn: (
      input: Pick<
        IpcRequest<'storyScenes:applyCompletionReview'>,
        'canonEvents' | 'memoryPromotions' | 'patchNotes' | 'sceneSummary'
      >,
    ) => {
      if (completionReview === null) {
        throw new Error('Completion review is unavailable.');
      }

      return window.infinity.storyScenes.applyCompletionReview({
        projectId,
        sessionId,
        reviewId: completionReview.id,
        ...input,
      });
    },
    onError: (error) => {
      setCompletionError(toUserFacingError(error, 'Не удалось применить завершение сцены.'));
    },
    onSuccess: (result) => {
      setCompletionError(null);
      setCompletionReview(result.review);
      setIsCompletionDialogOpen(false);
      updateSessionCache(result.session);
      invalidateContextState();
      void queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.projectMemory(projectId, sessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.projectMemory(projectId, null),
      });
      void queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.events(projectId) });
    },
  });
  const updatePlayerRoleMutation = useMutation({
    mutationFn: (nextRole: ScenePlayerRoleDraft) =>
      window.infinity.storyScenes.updatePlayerRole({
        projectId,
        sessionId,
        playerRoleEntityId: nextRole.playerRoleEntityId,
        playerRoleInstructions: nextRole.playerRoleInstructions,
        playerRoleLabel: nextRole.playerRoleLabel,
        playerRoleMode: nextRole.playerRoleMode,
      }),
    onError: (error) => {
      setRuntimeError(toUserFacingError(error, 'Не удалось обновить роль игрока.'));
    },
    onSuccess: (updatedSession) => {
      setRuntimeError(null);
      setIsRoleDialogOpen(false);
      setRoleDraft(null);
      updateSessionCache(updatedSession);
      invalidateContextState();
    },
  });
  const subjectiveProposalReviewMutation = useMutation({
    mutationFn: (input: SubjectiveProposalReviewInput) => {
      const payload: IpcRequest<'storyRuntime:applySubjectiveProposal'> = {
        projectId,
        sessionId,
        proposalId: input.proposalId,
      };

      return input.action === 'apply'
        ? window.infinity.storyRuntime.applySubjectiveProposal(payload)
        : window.infinity.storyRuntime.rejectSubjectiveProposal(payload);
    },
    onMutate: () => {
      setSubjectiveProposalError(null);
    },
    onError: (error) => {
      setSubjectiveProposalError(
        toUserFacingError(error, 'Не удалось обработать субъективное предложение.'),
      );
    },
    onSuccess: (result, input) => {
      setSubjectiveProposalError(null);

      const assistantMessage = result.assistantMessage;

      if (assistantMessage !== null) {
        queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
          messagePagesContainMessage(current, assistantMessage.id)
            ? upsertMessageIntoPages(current, assistantMessage)
            : current,
        );
        setDebugMessage((current) =>
          current?.id === assistantMessage.id ? assistantMessage : current,
        );
      }

      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });

      if (input.action === 'apply') {
        invalidateContextState();
      }
    },
  });

  useEffect(() => {
    return window.infinity.storyRuntime.onStreamEvent((event: StoryStreamEvent) => {
      const current = queryClient.getQueryData<MessagePagesData>(queryKey);
      const currentMessages = flattenMessagePages(current);
      const result = mergeChatStreamEvent(currentMessages, event, { projectId, sessionId });

      if (result.messages === currentMessages) {
        return;
      }

      queryClient.setQueryData<MessagePagesData>(
        queryKey,
        seedMessageWindow({
          messages: [...result.messages],
          pageInfo: {
            oldestOrderIndex: result.messages[0]?.orderIndex ?? null,
            newestOrderIndex: result.messages.at(-1)?.orderIndex ?? null,
            hasMoreBefore: current?.pages.some((page) => page.pageInfo.hasMoreBefore) ?? false,
            hasMoreAfter: current?.pages.some((page) => page.pageInfo.hasMoreAfter) ?? false,
          },
        }),
      );
      if (event.type === 'completed' || event.type === 'failed') {
        invalidateContextState();
      }
    });
  }, [invalidateContextState, projectId, queryClient, queryKey, sessionId]);

  function handleSubmit(): void {
    const content = draft.trim();

    if (!content || isReadOnly || sendMutation.isPending) {
      return;
    }

    sendMutation.mutate({ content });
  }

  function handleChoiceSelect(choice: StoryChoice): void {
    if (isReadOnly || sendMutation.isPending) {
      return;
    }

    sendMutation.mutate({
      content: choice.actionText,
      selectedChoiceId: choice.id,
    });
  }

  function handleDebugOpen(message: ChatMessage): void {
    subjectiveProposalReviewMutation.reset();
    setSubjectiveProposalError(null);
    setDebugMessage(message);
  }

  function handleDebugClose(): void {
    subjectiveProposalReviewMutation.reset();
    setSubjectiveProposalError(null);
    setDebugMessage(null);
  }

  function handleSubjectiveProposalInboxOpen(): void {
    subjectiveProposalReviewMutation.reset();
    setSubjectiveProposalError(null);
    setIsSubjectiveProposalInboxOpen(true);
  }

  function handleSubjectiveProposalInboxClose(): void {
    subjectiveProposalReviewMutation.reset();
    setSubjectiveProposalError(null);
    setSubjectiveProposalSourceFilter('all');
    setIsSubjectiveProposalInboxOpen(false);
  }

  function handleRoleDialogOpen(): void {
    setRoleDraft(playerRole);
    setIsRoleDialogOpen(true);
  }

  function handleRoleModeChange(playerRoleMode: ScenePlayerRoleMode): void {
    setRoleDraft((current) => {
      const base = current ?? playerRole;

      return {
        ...base,
        playerRoleEntityId: playerRoleMode === 'character' ? base.playerRoleEntityId : null,
        playerRoleLabel: getSceneRoleModeLabel(playerRoleMode),
        playerRoleMode,
      };
    });
  }

  function handleRoleCharacterChange(characterId: string): void {
    const character = charactersQuery.data?.find((item) => item.id === characterId);

    setRoleDraft((current) => {
      const base = current ?? playerRole;

      return {
        ...base,
        playerRoleEntityId: characterId || null,
        playerRoleLabel: character?.label ?? base.playerRoleLabel,
      };
    });
  }

  function handleRoleSave(): void {
    if (roleDraft === null || isReadOnly || updatePlayerRoleMutation.isPending) {
      return;
    }

    updatePlayerRoleMutation.mutate(roleDraft);
  }

  return (
    <section className={styles.screen} aria-labelledby="story-session-title">
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title} id="story-session-title">
            {session.title}
          </h1>
          <p className={styles.subtitle}>
            {sessionState.phase === 'completed' ? 'Сцена завершена' : 'Сцена активна'}
          </p>
        </div>
        <div className={styles.headerActions}>
          <Button
            disabled={isContextActionDisabled}
            onClick={() => setIsContextDialogOpen(true)}
            variant="secondary"
          >
            {contextActionLabel}
          </Button>
          <Button
            disabled={isReadOnly || updatePlayerRoleMutation.isPending}
            onClick={handleRoleDialogOpen}
            variant="secondary"
          >
            <UserRound aria-hidden="true" size={16} />
            Роль: {playerRole.playerRoleLabel}
          </Button>
          <Button onClick={() => openOverlay('storyCodex')} variant="secondary">
            <BookOpen aria-hidden="true" size={16} />
            Открыть кодекс
          </Button>
          <Button
            aria-label={pendingSubjectiveProposalActionLabel}
            onClick={handleSubjectiveProposalInboxOpen}
            variant="secondary"
          >
            <Brain aria-hidden="true" size={16} />
            Ревью психики
            <Badge className={styles.subjectiveInboxCount} tone="info">
              {pendingSubjectiveProposalCount}
            </Badge>
          </Button>
          {!isReadOnly && sessionState.isPlayable ? (
            <Button
              disabled={
                sendMutation.isPending || choicesMutation.isPending || completeMutation.isPending
              }
              onClick={() => completeMutation.mutate()}
              variant="secondary"
            >
              <CheckCircle2 aria-hidden="true" size={16} />
              Завершить сцену
            </Button>
          ) : pendingCompletionReview !== null ? (
            <Button
              disabled={applyCompletionMutation.isPending}
              onClick={() => {
                setCompletionReview(pendingCompletionReview);
                setCompletionError(null);
                setIsCompletionDialogOpen(true);
              }}
              variant="secondary"
            >
              <CheckCircle2 aria-hidden="true" size={16} />
              Открыть завершение
            </Button>
          ) : null}
          <SceneLengthIndicator signals={lengthSignals} />
        </div>
      </header>

      <div className={styles.body}>
        <div className={styles.transcript} aria-live="polite">
          {messagesQuery.isPending ? (
            <EmptyState className={styles.empty} title="Загрузка сцены" />
          ) : messages.length === 0 ? (
            <EmptyState className={styles.empty} title="Сцена готова" />
          ) : (
            messages.map((message) => (
              <StoryMessageItem
                choicePendingForMessageId={
                  choicesMutation.isPending ? choicesMutation.variables?.id : null
                }
                isReadOnly={isReadOnly}
                key={message.id}
                latestAssistantId={latestAssistantId}
                message={message}
                onGenerateChoices={(target) => choicesMutation.mutate(target)}
                onOpenDebug={handleDebugOpen}
                onOpenTrace={setTraceMessage}
                onSelectChoice={handleChoiceSelect}
              />
            ))
          )}
        </div>

        <div className={styles.composer}>
          {runtimeError ? <p className={styles.runtimeError}>{runtimeError.message}</p> : null}
          <ComposerBase
            aria-label="Действие игрока"
            className={styles.composerSurface}
            disabled={isReadOnly || sendMutation.isPending}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={isReadOnly ? 'Сцена завершена' : getSceneComposerPlaceholder(playerRole)}
            trailingActions={
              <IconButton
                className={styles.composerActions}
                disabled={isReadOnly || sendMutation.isPending || draft.trim().length === 0}
                label="Отправить действие"
                onClick={handleSubmit}
              >
                <Send aria-hidden="true" size={18} />
              </IconButton>
            }
            value={draft}
          />
        </div>
      </div>

      {debugMessage ? (
        <StoryDebugDialog
          message={debugMessage}
          onApplySubjectiveProposal={(proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'apply', proposalId })
          }
          onClose={handleDebugClose}
          onRejectSubjectiveProposal={(proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'reject', proposalId })
          }
          subjectiveProposalError={subjectiveProposalError}
          subjectiveProposalPendingAction={
            subjectiveProposalReviewMutation.isPending
              ? (subjectiveProposalReviewMutation.variables?.action ?? null)
              : null
          }
          subjectiveProposalPendingProposalId={
            subjectiveProposalReviewMutation.isPending
              ? (subjectiveProposalReviewMutation.variables?.proposalId ?? null)
              : null
          }
        />
      ) : null}
      {isSubjectiveProposalInboxOpen ? (
        <SubjectiveProposalInboxDialog
          error={
            pendingSubjectiveProposalsQuery.isError
              ? toUserFacingError(
                  pendingSubjectiveProposalsQuery.error,
                  'Не удалось загрузить ревью психики.',
                ).message
              : null
          }
          isLoading={pendingSubjectiveProposalsQuery.isPending}
          isRefreshing={pendingSubjectiveProposalsQuery.isFetching}
          onApply={(proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'apply', proposalId })
          }
          onClose={handleSubjectiveProposalInboxClose}
          onReject={(proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'reject', proposalId })
          }
          proposals={pendingSubjectiveProposalsQuery.data ?? []}
          reviewError={subjectiveProposalError?.message ?? null}
          reviewPendingAction={
            subjectiveProposalReviewMutation.isPending
              ? (subjectiveProposalReviewMutation.variables?.action ?? null)
              : null
          }
          reviewPendingProposalId={
            subjectiveProposalReviewMutation.isPending
              ? (subjectiveProposalReviewMutation.variables?.proposalId ?? null)
              : null
          }
          sourceFilter={subjectiveProposalSourceFilter}
          storyEntityLabelById={storyEntityLabelById}
          onSourceFilterChange={setSubjectiveProposalSourceFilter}
        />
      ) : null}
      {isContextDialogOpen && contextQuery.data !== undefined ? (
        <ContextUsageDialog
          onClose={() => setIsContextDialogOpen(false)}
          state={contextQuery.data}
        />
      ) : null}
      {isRoleDialogOpen && roleDraft !== null ? (
        <ScenePlayerRoleDialog
          characters={charactersQuery.data ?? []}
          error={
            updatePlayerRoleMutation.isError
              ? toUserFacingError(
                  updatePlayerRoleMutation.error,
                  'Не удалось обновить роль игрока.',
                ).message
              : null
          }
          isSaving={updatePlayerRoleMutation.isPending}
          onCancel={() => {
            setIsRoleDialogOpen(false);
            setRoleDraft(null);
          }}
          onCharacterChange={handleRoleCharacterChange}
          onModeChange={handleRoleModeChange}
          onRoleChange={(patch) =>
            setRoleDraft((current) => (current === null ? current : { ...current, ...patch }))
          }
          onSave={handleRoleSave}
          role={roleDraft}
        />
      ) : null}
      {traceMessage !== null && isMessageTraceUiEnabled() ? (
        <MessageTraceDialog
          assistantMessageId={traceMessage.id}
          onClose={() => setTraceMessage(null)}
          sessionId={sessionId}
        />
      ) : null}
      {isCompletionDialogOpen && completionReview !== null ? (
        <StorySceneCompletionReviewDialog
          error={completionError}
          isApplying={applyCompletionMutation.isPending}
          onApply={(payload) => applyCompletionMutation.mutate(payload)}
          onClose={() => setIsCompletionDialogOpen(false)}
          review={completionReview}
        />
      ) : null}
    </section>
  );
}

function StoryMessageItem({
  choicePendingForMessageId,
  isReadOnly,
  latestAssistantId,
  message,
  onGenerateChoices,
  onOpenDebug,
  onOpenTrace,
  onSelectChoice,
}: {
  readonly choicePendingForMessageId: string | null;
  readonly isReadOnly: boolean;
  readonly latestAssistantId: string | null;
  readonly message: ChatMessage;
  readonly onGenerateChoices: (message: ChatMessage) => void;
  readonly onOpenDebug: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
}): JSX.Element {
  const isAssistant = message.role === 'assistant';
  const choices = getStoryChoicesFromMessage(message);
  const isChoicePending = choicePendingForMessageId === message.id;
  const canGenerateChoices =
    !isReadOnly && isAssistant && message.status === 'complete' && message.id === latestAssistantId;

  return (
    <article
      className={[
        styles.message,
        isAssistant ? styles.messageAssistant : styles.messageUser,
        message.status === 'error' ? styles.messageError : undefined,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className={styles.messageHeader}>
        <span>{isAssistant ? 'Нарратор' : 'Игрок'}</span>
        <span>{formatMessageTime(message.createdAt)}</span>
      </div>
      <div className={styles.messageContent}>{message.content}</div>

      {isAssistant ? (
        <div className={styles.messageActions}>
          {isMessageTraceUiEnabled() ? (
            <IconButton label="Открыть трейс ответа" onClick={() => onOpenTrace(message)}>
              <Route aria-hidden="true" size={16} />
            </IconButton>
          ) : null}
          <IconButton label="Детали хода" onClick={() => onOpenDebug(message)}>
            <Bug aria-hidden="true" size={16} />
          </IconButton>
          {canGenerateChoices ? (
            <Button
              disabled={isChoicePending}
              onClick={() => onGenerateChoices(message)}
              variant="secondary"
            >
              {choices.length > 0 ? (
                <RefreshCw aria-hidden="true" size={16} />
              ) : (
                <Sparkles aria-hidden="true" size={16} />
              )}
              {choices.length > 0 ? 'Обновить варианты' : 'Сгенерировать варианты'}
            </Button>
          ) : null}
        </div>
      ) : null}

      {isAssistant && choices.length > 0 ? (
        <div className={styles.choicePanel}>
          <div className={styles.choiceList}>
            {choices.map((choice) => (
              <Button
                className={styles.choiceButton}
                disabled={isReadOnly}
                key={choice.id}
                onClick={() => onSelectChoice(choice)}
                variant="ghost"
              >
                {choice.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

function SceneLengthIndicator({ signals }: { readonly signals: SceneLengthSignals }): JSX.Element {
  const tone =
    signals.status === 'wrap' ? 'warning' : signals.status === 'watch' ? 'info' : 'success';
  const label =
    signals.status === 'wrap'
      ? 'Пора подвязывать'
      : signals.status === 'watch'
        ? 'Близко к цели'
        : 'В пределах сцены';

  return (
    <div className={styles.lengthBar} aria-label="Длина сцены">
      <StatusChip dotLabel={label} tone={tone}>
        {label}
      </StatusChip>
      <span className={styles.lengthMetric}>Ходов: {signals.userTurnCount}</span>
      <span className={styles.lengthMetric}>Слов: {signals.assistantWordCount}</span>
      <span className={styles.lengthMetric}>Дельт: {signals.stateDeltaCount}</span>
    </div>
  );
}

function getPendingSubjectiveProposalsQueryKey(
  projectId: string,
  sessionId: string,
): PendingSubjectiveProposalsQueryKey {
  return ['storyRuntime', 'pendingSubjectiveProposals', projectId, sessionId];
}

function SubjectiveProposalInboxDialog({
  error,
  isLoading,
  isRefreshing,
  onApply,
  onClose,
  onReject,
  onSourceFilterChange,
  proposals,
  reviewError,
  reviewPendingAction,
  reviewPendingProposalId,
  sourceFilter,
  storyEntityLabelById,
}: {
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly onApply: (proposalId: string) => void;
  readonly onClose: () => void;
  readonly onReject: (proposalId: string) => void;
  readonly onSourceFilterChange: (filter: SubjectiveProposalSourceFilter) => void;
  readonly proposals: readonly PendingSubjectiveProposal[];
  readonly reviewError: string | null;
  readonly reviewPendingAction: SubjectiveProposalReviewAction | null;
  readonly reviewPendingProposalId: string | null;
  readonly sourceFilter: SubjectiveProposalSourceFilter;
  readonly storyEntityLabelById: ReadonlyMap<string, string>;
}): JSX.Element {
  const titleId = 'story-subjective-proposal-inbox-title';
  const isAnyReviewPending = reviewPendingProposalId !== null;
  const sourceFilterOptions = getSubjectiveProposalSourceFilterOptions(proposals);
  const filteredProposals = filterSubjectiveInboxProposals(proposals, sourceFilter);
  const formatEntity = useCallback(
    (id: string | null, options?: { readonly selfLabel?: string }): string => {
      if (id === null) {
        return options?.selfLabel ?? 'self';
      }

      return storyEntityLabelById.get(id) ?? id;
    },
    [storyEntityLabelById],
  );
  const proposalGroups = groupSubjectiveInboxProposals(filteredProposals, formatEntity);

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Ревью психики сцены"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.subjectiveInbox}>
            {error ? (
              <StatusChip dotLabel={error} role="alert" tone="warning">
                {error}
              </StatusChip>
            ) : null}
            {error ? null : isLoading ? (
              <EmptyState title="Загрузка ревью" />
            ) : proposals.length === 0 ? (
              <EmptyState
                description="В этой сцене сейчас нет ожидающих субъективных изменений."
                title="Нет ожидающих ревью"
              />
            ) : (
              <>
                <div
                  aria-label="Фильтр источника субъективных предложений"
                  className={styles.subjectiveInboxFilters}
                  role="group"
                >
                  {sourceFilterOptions.map((option) => (
                    <Button
                      aria-pressed={option.id === sourceFilter}
                      key={option.id}
                      onClick={() => onSourceFilterChange(option.id)}
                      variant={option.id === sourceFilter ? 'primary' : 'ghost'}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
                {filteredProposals.length === 0 ? (
                  <EmptyState
                    description="Для выбранного источника нет ожидающих субъективных изменений."
                    title="Нет предложений в фильтре"
                  />
                ) : (
                  <div className={styles.subjectiveInboxGroupList}>
                    {proposalGroups.map((group) => (
                      <section className={styles.subjectiveInboxGroup} key={group.holderLabel}>
                        <h3 className={styles.subjectiveInboxGroupTitle}>{group.holderLabel}</h3>
                        <div className={styles.subjectiveInboxList}>
                          {group.proposals.map((proposal) => {
                            const isReviewPending = reviewPendingProposalId === proposal.id;
                            const isApplying = isReviewPending && reviewPendingAction === 'apply';
                            const isRejecting =
                              isReviewPending && reviewPendingAction === 'reject';
                            const evidenceCount = proposal.proposedValue.evidence.length;
                            const applyHintLabel =
                              formatSubjectiveProposalApplyHintLabel(proposal);

                            return (
                              <div className={styles.subjectiveInboxItem} key={proposal.id}>
                                <div className={styles.subjectiveInboxItemHeader}>
                                  <span className={styles.subjectiveInboxId}>{proposal.id}</span>
                                  <div className={styles.subjectiveInboxBadges}>
                                    <Badge tone="info">{proposal.source}</Badge>
                                    <StatusChip dotLabel={proposal.status} tone="info">
                                      {proposal.status}
                                    </StatusChip>
                                    <Badge>{`${proposal.kind} / ${proposal.stateKey}`}</Badge>
                                  </div>
                                </div>
                                <span className={styles.subjectiveInboxRoute}>
                                  {formatEntity(proposal.holderEntityId)} -&gt;{' '}
                                  {formatEntity(proposal.targetEntityId, { selfLabel: 'self' })}
                                </span>
                                <p className={styles.subjectiveInboxSummary}>
                                  {proposal.proposedValue.summary}
                                </p>
                                <div className={styles.subjectiveInboxMetaLine}>
                                  <span>
                                    confidence{' '}
                                    {formatDebugNumber(proposal.proposedValue.confidence)}
                                  </span>
                                  <span>evidence {evidenceCount}</span>
                                  {applyHintLabel ? (
                                    <Badge
                                      tone={
                                        proposal.applyHint?.effect === 'overwrite'
                                          ? 'warning'
                                          : 'success'
                                      }
                                    >
                                      {applyHintLabel}
                                    </Badge>
                                  ) : null}
                                </div>
                                {proposal.rationale.trim().length > 0 ? (
                                  <p className={styles.subjectiveInboxRationale}>
                                    {proposal.rationale}
                                  </p>
                                ) : null}
                                {proposal.status === 'pending' ? (
                                  <div className={styles.subjectiveInboxActions}>
                                    <Button
                                      disabled={isAnyReviewPending}
                                      onClick={() => onApply(proposal.id)}
                                      variant="secondary"
                                    >
                                      <CheckCircle2 aria-hidden="true" size={16} />
                                      {isApplying ? 'Применяю...' : 'Применить'}
                                    </Button>
                                    <Button
                                      disabled={isAnyReviewPending}
                                      onClick={() => onReject(proposal.id)}
                                      variant="ghost"
                                    >
                                      <X aria-hidden="true" size={16} />
                                      {isRejecting ? 'Отклоняю...' : 'Отклонить'}
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </>
            )}
            {reviewError ? (
              <StatusChip
                className={styles.subjectiveProposalError}
                dotLabel={reviewError}
                role="alert"
                tone="warning"
              >
                {reviewError}
              </StatusChip>
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          {isRefreshing && !isLoading ? (
            <span className={styles.subjectiveInboxRefresh}>Обновляю...</span>
          ) : null}
          <Button onClick={onClose} variant="secondary">
            <X aria-hidden="true" size={16} />
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function messagePagesContainMessage(
  data: MessagePagesData | undefined,
  messageId: string,
): boolean {
  return (
    data?.pages.some((page) => page.messages.some((message) => message.id === messageId)) ?? false
  );
}

function ScenePlayerRoleDialog({
  characters,
  error,
  isSaving,
  onCancel,
  onCharacterChange,
  onModeChange,
  onRoleChange,
  onSave,
  role,
}: {
  readonly characters: readonly IpcResponse<'storyCodex:listEntities'>[number][];
  readonly error: string | null;
  readonly isSaving: boolean;
  readonly onCancel: () => void;
  readonly onCharacterChange: (characterId: string) => void;
  readonly onModeChange: (mode: ScenePlayerRoleMode) => void;
  readonly onRoleChange: (patch: Partial<ScenePlayerRoleDraft>) => void;
  readonly onSave: () => void;
  readonly role: ScenePlayerRoleDraft;
}): JSX.Element {
  const titleId = 'story-scene-role-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Роль игрока в сцене"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.roleForm}>
            <label className={styles.roleField}>
              <span>Режим</span>
              <select
                aria-label="Режим роли игрока"
                onChange={(event) => onModeChange(event.currentTarget.value as ScenePlayerRoleMode)}
                value={role.playerRoleMode}
              >
                {sceneRoleModeOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.roleField}>
              <span>Персонаж</span>
              <select
                aria-label="Персонаж игрока"
                disabled={role.playerRoleMode !== 'character'}
                onChange={(event) => onCharacterChange(event.currentTarget.value)}
                value={role.playerRoleEntityId ?? ''}
              >
                <option value="">Без привязки</option>
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {formatStoryEntityRef(character)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.roleField}>
              <span>Название роли</span>
              <input
                aria-label="Название роли игрока"
                onChange={(event) => onRoleChange({ playerRoleLabel: event.currentTarget.value })}
                value={role.playerRoleLabel}
              />
            </label>
            <label className={styles.roleField}>
              <span>Инструкции роли</span>
              <textarea
                aria-label="Инструкции роли игрока"
                onChange={(event) =>
                  onRoleChange({ playerRoleInstructions: event.currentTarget.value })
                }
                rows={5}
                value={role.playerRoleInstructions}
              />
            </label>
            {error ? (
              <StatusChip dotLabel={error} role="alert" tone="warning">
                {error}
              </StatusChip>
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button disabled={isSaving} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isSaving} onClick={onSave} variant="primary">
            <CheckCircle2 aria-hidden="true" size={16} />
            {isSaving ? 'Сохраняю...' : 'Сохранить роль'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function StoryDebugDialog({
  message,
  onApplySubjectiveProposal,
  onClose,
  onRejectSubjectiveProposal,
  subjectiveProposalError,
  subjectiveProposalPendingAction,
  subjectiveProposalPendingProposalId,
}: {
  readonly message: ChatMessage;
  readonly onApplySubjectiveProposal: (proposalId: string) => void;
  readonly onClose: () => void;
  readonly onRejectSubjectiveProposal: (proposalId: string) => void;
  readonly subjectiveProposalError: UserFacingError | null;
  readonly subjectiveProposalPendingAction: SubjectiveProposalReviewAction | null;
  readonly subjectiveProposalPendingProposalId: string | null;
}): JSX.Element {
  const mechanics = getStoryMechanicsDebug(message);
  const agentic = getStoryAgenticDebug(message);
  const characterAgents = getStoryCharacterAgentsDebug(message);
  const choiceGeneration = getStoryChoiceGenerationDebug(message);
  const subjectiveProposals = getStorySubjectiveProposalsDebug(message);
  const titleId = 'story-debug-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader closeLabel="Закрыть" onClose={onClose} title="Детали хода" titleId={titleId} />
        <ModalBody>
          <div className={styles.debugList}>
            {mechanics ? (
              Object.entries(mechanics).map(([key, value]) => (
                <DebugRow key={key} label={key} value={value} />
              ))
            ) : (
              <Badge tone="info">Механики не записаны</Badge>
            )}
            {choiceGeneration ? (
              <DebugRow label="choiceGeneration" value={choiceGeneration} />
            ) : null}
            {agentic ? <DebugRow label="agentic" value={agentic} /> : null}
            {characterAgents ? (
              <>
                <DebugRow label="characterAgents" value={characterAgents} />
                <CharacterAgentPsycheSignalsDebugBlock value={characterAgents} />
              </>
            ) : null}
            {subjectiveProposals ? (
              <SubjectiveProposalsDebugBlock
                onApply={onApplySubjectiveProposal}
                onReject={onRejectSubjectiveProposal}
                reviewError={subjectiveProposalError?.message ?? null}
                reviewPendingAction={subjectiveProposalPendingAction}
                reviewPendingProposalId={subjectiveProposalPendingProposalId}
                value={subjectiveProposals}
              />
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose} variant="secondary">
            <X aria-hidden="true" size={16} />
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function CharacterAgentPsycheSignalsDebugBlock({
  value,
}: {
  readonly value: StoryCharacterAgentsDebug;
}): JSX.Element | null {
  const rows = value.runs.flatMap((run) =>
    readCharacterAgentDebugPsycheSignals(run).map((signal, index) => ({
      actorLabel: run.sanitizedIntent?.displayName || run.displayName || run.refSlug || run.runId,
      key: `${run.runId}:${index}`,
      signal,
    })),
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>characterAgentPsycheSignals</span>
      <div className={styles.characterAgentPsycheList}>
        {rows.map((row) => (
          <div className={styles.characterAgentPsycheItem} key={row.key}>
            <span className={styles.characterAgentPsycheMeta}>actor: {row.actorLabel}</span>
            <span className={styles.characterAgentPsycheMeta}>
              signal: {row.signal.kind} / {row.signal.stateKey}
            </span>
            <span>summary: {row.signal.summary}</span>
            <span className={styles.characterAgentPsycheMeta}>
              target {row.signal.targetEntityId ?? 'self'} / confidence{' '}
              {formatDebugNumber(row.signal.confidence)}
              {row.signal.band === null ? '' : ` / band ${row.signal.band}`}
            </span>
            {row.signal.rationale ? (
              <span className={styles.characterAgentPsycheMeta}>{row.signal.rationale}</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function SubjectiveProposalsDebugBlock({
  onApply,
  onReject,
  reviewError,
  reviewPendingAction,
  reviewPendingProposalId,
  value,
}: {
  readonly onApply: (proposalId: string) => void;
  readonly onReject: (proposalId: string) => void;
  readonly reviewError: string | null;
  readonly reviewPendingAction: SubjectiveProposalReviewAction | null;
  readonly reviewPendingProposalId: string | null;
  readonly value: StorySubjectiveProposalsDebug;
}): JSX.Element {
  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>subjectiveProposals</span>
      <div className={styles.subjectiveProposalList}>
        <div className={styles.subjectiveProposalHeader}>
          <span>{value.status}</span>
          <span>{value.items.length}</span>
        </div>
        {value.items.map((item) => {
          const isReviewPending = reviewPendingProposalId === item.id;
          const isAnyReviewPending = reviewPendingProposalId !== null;
          const isApplying = isReviewPending && reviewPendingAction === 'apply';
          const isRejecting = isReviewPending && reviewPendingAction === 'reject';

          return (
            <div className={styles.subjectiveProposalItem} key={item.id}>
              <span className={styles.subjectiveProposalMeta}>
                {item.id} / {item.status} / {item.kind}
              </span>
              <span className={styles.subjectiveProposalMeta}>source: {item.source}</span>
              <span>{item.summary}</span>
              <span className={styles.subjectiveProposalMeta}>
                {item.holderEntityId}
                {item.targetEntityId === null ? '' : ` -> ${item.targetEntityId}`} / confidence{' '}
                {formatDebugNumber(item.confidence)}
              </span>
              {item.rationale ? (
                <span className={styles.subjectiveProposalMeta}>{item.rationale}</span>
              ) : null}
              {item.status === 'pending' ? (
                <div className={styles.subjectiveProposalActions}>
                  <Button
                    disabled={isAnyReviewPending}
                    onClick={() => onApply(item.id)}
                    variant="secondary"
                  >
                    <CheckCircle2 aria-hidden="true" size={16} />
                    {isApplying ? 'Применяю...' : 'Применить'}
                  </Button>
                  <Button
                    disabled={isAnyReviewPending}
                    onClick={() => onReject(item.id)}
                    variant="ghost"
                  >
                    <X aria-hidden="true" size={16} />
                    {isRejecting ? 'Отклоняю...' : 'Отклонить'}
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
        {reviewError ? (
          <StatusChip
            className={styles.subjectiveProposalError}
            dotLabel={reviewError}
            role="alert"
            tone="warning"
          >
            {reviewError}
          </StatusChip>
        ) : null}
        {value.error ? <span className={styles.subjectiveProposalMeta}>{value.error}</span> : null}
        <pre className={styles.debugValue}>{formatDebugValue(value)}</pre>
      </div>
    </div>
  );
}

function DebugRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: unknown;
}): JSX.Element {
  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>{label}</span>
      <pre className={styles.debugValue}>{formatDebugValue(value)}</pre>
    </div>
  );
}

function readCharacterAgentDebugPsycheSignals(
  run: StoryCharacterAgentsDebug['runs'][number],
): readonly StoryCharacterAgentPsycheSignal[] {
  if (run.sanitizedIntent?.psycheSignals && run.sanitizedIntent.psycheSignals.length > 0) {
    return run.sanitizedIntent.psycheSignals;
  }

  return run.psycheSignals ?? [];
}

function formatDebugValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  return JSON.stringify(sanitizeDebugValueForDisplay(value), null, 2) ?? '';
}

function formatDebugNumber(value: number): string {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2).replace(/0+$/u, '');
}

const storyEntityIdDebugFields = new Set([
  'entityId',
  'holderEntityId',
  'sourceEntityId',
  'targetEntityId',
  'playerRoleEntityId',
]);

const storyEntityRefSlugDebugFields: Readonly<Record<string, readonly string[]>> = {
  entityId: ['refSlug'],
  holderEntityId: ['holderRefSlug', 'refSlug'],
  sourceEntityId: ['sourceRefSlug', 'refSlug'],
  targetEntityId: ['targetRefSlug', 'refSlug'],
  playerRoleEntityId: ['playerRoleRefSlug', 'refSlug'],
};

function sanitizeDebugValueForDisplay(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDebugValueForDisplay(item));
  }

  if (!isRecord(value)) {
    return value;
  }

  const sanitized: Record<string, unknown> = {};

  Object.entries(value).forEach(([key, item]) => {
    if (storyEntityIdDebugFields.has(key) && shouldRedactDebugStoryEntityId(value, key)) {
      sanitized[key] = readDebugStoryEntityRefSlug(value, key) ?? '[internal story entity id]';
      return;
    }

    sanitized[key] = sanitizeDebugValueForDisplay(item);
  });

  return sanitized;
}

function shouldRedactDebugStoryEntityId(record: Record<string, unknown>, field: string): boolean {
  return (
    hasDebugStoryEntityRefSlugSibling(record, field) || isDebugStoryEntityReferenceShape(record)
    || isCharacterAgentIntentDebugShape(record)
  );
}

function hasDebugStoryEntityRefSlugSibling(
  record: Record<string, unknown>,
  field: string,
): boolean {
  const refSlugFields = storyEntityRefSlugDebugFields[field] ?? [];

  return refSlugFields.some((refSlugField) => refSlugField in record);
}

function isDebugStoryEntityReferenceShape(record: Record<string, unknown>): boolean {
  return (
    'entityId' in record &&
    'kindId' in record &&
    ('label' in record || 'name' in record || 'summary' in record)
  );
}

function isCharacterAgentIntentDebugShape(record: Record<string, unknown>): boolean {
  return (
    'entityId' in record &&
    'displayName' in record &&
    ('intent' in record || 'publicIntent' in record || 'psycheSignals' in record)
  );
}

function readDebugStoryEntityRefSlug(
  record: Record<string, unknown>,
  field: string,
): string | null {
  const refSlugFields = storyEntityRefSlugDebugFields[field] ?? [];

  for (const refSlugField of refSlugFields) {
    const refSlug = record[refSlugField];

    if (typeof refSlug === 'string' && refSlug.trim().length > 0) {
      return refSlug;
    }
  }

  return null;
}

function getScenePlayerRole(session: StorySession): ScenePlayerRoleDraft {
  const sceneSetup = getSceneSetup(session);
  const playerRoleMode = normalizeSceneRoleMode(sceneSetup.playerRoleMode);
  const playerRoleLabel =
    readString(sceneSetup.playerRoleLabel) || getSceneRoleModeLabel(playerRoleMode);

  return {
    playerRoleEntityId: readNullableString(sceneSetup.playerRoleEntityId),
    playerRoleInstructions:
      readString(sceneSetup.playerRoleInstructions) ||
      'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
    playerRoleLabel,
    playerRoleMode,
  };
}

function getSceneSetup(session: StorySession): Record<string, unknown> {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.story) || !isRecord(settings.story.sceneSetup)) {
    return {};
  }

  return settings.story.sceneSetup;
}

function normalizeSceneRoleMode(value: unknown): ScenePlayerRoleMode {
  if (value === 'character' || value === 'custom' || value === 'director' || value === 'observer') {
    return value;
  }

  return 'observer';
}

function getSceneRoleModeLabel(mode: ScenePlayerRoleMode): string {
  return sceneRoleModeOptions.find((option) => option.id === mode)?.label ?? 'Наблюдатель';
}

function getSceneComposerPlaceholder(role: ScenePlayerRoleDraft): string {
  if (role.playerRoleMode === 'character') {
    return `Что делает ${role.playerRoleLabel || 'персонаж'}?`;
  }

  if (role.playerRoleMode === 'director') {
    return 'Как направить сцену?';
  }

  if (role.playerRoleMode === 'custom') {
    return `Действие роли: ${role.playerRoleLabel || 'своя роль'}`;
  }

  return 'Что меняется в сцене?';
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toUserFacingError(error: unknown, fallback: string): UserFacingError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string'
  ) {
    return error.userFacing as UserFacingError;
  }

  return {
    code: 'internal',
    message: fallback,
  };
}
