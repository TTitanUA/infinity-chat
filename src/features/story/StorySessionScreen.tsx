import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useUiStore } from '@app/state';
import { formatContextPercent } from '@features/chat/chat-context-state-model';
import {
  flattenMessagePages,
  type MessagePage,
  type MessagePagesData,
} from '@features/chat/chat-message-pages';
import type { ChatMessage } from '@features/chat/chat-message-model';
import { isMessageTraceUiEnabled } from '@features/chat/message-trace-ui';
import { MessageTraceDialog } from '@features/chat/MessageTraceDialog';
import { memoryQueryKeys } from '@features/memory/memory-query-keys';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { IpcRequest, IpcResponse, UserFacingError } from '@shared/ipc';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  getSceneLengthSignals,
  getStoryCompletionReviewFromSession,
  getStorySessionState,
  type StoryChoice,
  type StorySession,
} from './story-session-model';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { StorySessionScreenView } from './session/StorySessionScreenView';
import {
  replaceStoryRuntimeTurnBranch,
  upsertExistingStoryRuntimeMessage,
  upsertStoryRuntimeAssistantMessage,
  upsertStoryRuntimeTurnMessages,
} from './session/story-session-message-cache';
import { toStorySessionUserFacingError } from './session/story-session-screen-errors';
import {
  getScenePlayerRole,
  getSceneRoleModeLabel,
  type ScenePlayerRoleDraft,
  type ScenePlayerRoleMode,
} from './session/story-scene-player-role';
import { useStorySessionStreamMessages } from './session/use-story-session-stream-messages';
import { storyQueryKeys } from './story-query-keys';
import {
  getSceneCheckpointReviewCount,
  type StorySceneCheckpoint,
} from './story-scene-checkpoint-model';
import type { SubjectiveProposalSourceFilter } from './story-subjective-inbox-model';

type NarratorRegenerationRequest = {
  readonly kind: 'regenerate' | 'retry';
  readonly message: ChatMessage;
  readonly instructions?: string;
};

export function StorySessionScreen({
  projectId,
  session,
  sessionId,
}: {
  readonly projectId: string;
  readonly session: StorySession;
  readonly sessionId: string;
}) {
  const queryClient = useQueryClient();
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [sessionOverride, setSessionOverride] = useState<StorySession | null>(null);
  const [draft, setDraft] = useState('');
  const [completionReview, setCompletionReview] = useState<NonNullable<
    IpcResponse<'storyScenes:getCompletionReview'>
  > | null>(null);
  const [isCompletionDialogOpen, setIsCompletionDialogOpen] = useState(false);
  const [completionError, setCompletionError] = useState<UserFacingError | null>(null);
  const [isContextDialogOpen, setIsContextDialogOpen] = useState(false);
  const [isRoleDialogOpen, setIsRoleDialogOpen] = useState(false);
  const [roleDraft, setRoleDraft] = useState<ScenePlayerRoleDraft | null>(null);
  const [debugMessage, setDebugMessage] = useState<ChatMessage | null>(null);
  const [regeneratingMessage, setRegeneratingMessage] = useState<ChatMessage | null>(null);
  const [isSceneCheckpointsDialogOpen, setIsSceneCheckpointsDialogOpen] = useState(false);
  const [isSubjectiveProposalInboxOpen, setIsSubjectiveProposalInboxOpen] = useState(false);
  const [subjectiveProposalSourceFilter, setSubjectiveProposalSourceFilter] =
    useState<SubjectiveProposalSourceFilter>('all');
  const [subjectiveProposalError, setSubjectiveProposalError] = useState<UserFacingError | null>(
    null,
  );
  const [sceneCheckpointError, setSceneCheckpointError] = useState<UserFacingError | null>(null);
  const [runtimeError, setRuntimeError] = useState<UserFacingError | null>(null);
  const [traceMessage, setTraceMessage] = useState<ChatMessage | null>(null);
  const queryKey = useMemo(() => storyQueryKeys.sessionMessagePages(sessionId), [sessionId]);
  const contextQueryKey = useMemo(
    () => storyQueryKeys.contextState(projectId, sessionId),
    [projectId, sessionId],
  );
  const pendingSubjectiveProposalsQueryKey = useMemo(
    () => ['storyRuntime', 'pendingSubjectiveProposals', projectId, sessionId] as const,
    [projectId, sessionId],
  );
  const sceneCheckpointsQueryKey = useMemo(
    () => ['storySceneCheckpoints', projectId, sessionId] as const,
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
  const sceneCheckpointsQuery = useQuery({
    queryKey: sceneCheckpointsQueryKey,
    queryFn: () => window.infinity.storySceneCheckpoints.list({ projectId, sessionId }),
    refetchInterval: isSceneCheckpointsDialogOpen ? 2000 : false,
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
        (storyEntitiesQuery.data ?? []).map(
          (entity) => [entity.id, formatStoryEntityRef(entity)] as const,
        ),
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
  const sceneCheckpointReviewCount = getSceneCheckpointReviewCount(
    sceneCheckpointsQuery.data ?? [],
  );
  const sceneCheckpointActionLabel = `Сводки сцены: ${sceneCheckpointReviewCount}`;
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
    mutationFn: (input: { readonly content: string; readonly selectedChoiceId?: string }) => {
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
    onMutate: () => {
      setRuntimeError(null);
      setDraft('');
    },
    onError: (error) => {
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось отправить действие.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertStoryRuntimeTurnMessages(current, result),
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
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось сгенерировать варианты.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      invalidateContextState();
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertStoryRuntimeAssistantMessage(current, result.assistantMessage),
      );
    },
  });
  const regenerateNarratorMutation = useMutation({
    mutationFn: (input: NarratorRegenerationRequest) => {
      const instructions = input.instructions?.trim();

      return window.infinity.storyRuntime.regenerateAssistantMessage({
        projectId,
        sessionId,
        assistantMessageId: input.message.id,
        ...(instructions ? { instructions } : {}),
      });
    },
    onError: (error, input) => {
      setRuntimeError(
        toStorySessionUserFacingError(
          error,
          input.kind === 'retry'
            ? 'Не удалось повторить ход нарратора.'
            : 'Не удалось перегенерировать ответ.',
        ),
      );
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      setRegeneratingMessage(null);
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        replaceStoryRuntimeTurnBranch(current, result),
      );
    },
  });
  const completeMutation = useMutation({
    mutationFn: () => window.infinity.storyScenes.complete({ projectId, sessionId }),
    onError: (error) => {
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось завершить сцену.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      setCompletionError(null);
      setCompletionReview(result.review);
      setIsCompletionDialogOpen(true);
      updateSessionCache(result.session);
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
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
      setCompletionError(
        toStorySessionUserFacingError(error, 'Не удалось применить завершение сцены.'),
      );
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
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось обновить роль игрока.'));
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
    mutationFn: (input: { readonly action: 'apply' | 'reject'; readonly proposalId: string }) => {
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
        toStorySessionUserFacingError(error, 'Не удалось обработать субъективное предложение.'),
      );
    },
    onSuccess: (result, input) => {
      setSubjectiveProposalError(null);

      const assistantMessage = result.assistantMessage;

      if (assistantMessage !== null) {
        queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
          upsertExistingStoryRuntimeMessage(current, assistantMessage),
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
  const sceneCheckpointReviewMutation = useMutation({
    mutationFn: (input: {
      readonly action: 'approve' | 'exclude' | 'regenerate' | 'update';
      readonly checkpointId: string;
      readonly content?: string;
      readonly instructions?: string;
    }) => {
      const base = {
        projectId,
        sessionId,
        checkpointId: input.checkpointId,
      };

      if (input.action === 'approve') {
        return window.infinity.storySceneCheckpoints.approve(base);
      }

      if (input.action === 'exclude') {
        return window.infinity.storySceneCheckpoints.exclude(base);
      }

      if (input.action === 'regenerate') {
        return window.infinity.storySceneCheckpoints.regenerate({
          ...base,
          instructions: input.instructions ?? '',
        });
      }

      return window.infinity.storySceneCheckpoints.update({
        ...base,
        content: input.content ?? '',
      });
    },
    onMutate: () => {
      setSceneCheckpointError(null);
    },
    onError: (error) => {
      setSceneCheckpointError(
        toStorySessionUserFacingError(error, 'Не удалось обработать сводку сцены.'),
      );
    },
    onSuccess: (checkpoint) => {
      setSceneCheckpointError(null);
      queryClient.setQueryData<StorySceneCheckpoint[]>(sceneCheckpointsQueryKey, (current) => {
        if (current === undefined) {
          return [checkpoint];
        }

        return current.map((item) => (item.id === checkpoint.id ? checkpoint : item));
      });
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
    },
  });

  useStorySessionStreamMessages({
    onFinalEvent: invalidateContextState,
    projectId,
    queryClient,
    queryKey,
    sessionId,
  });

  function handleSubmit(): void {
    const content = draft.trim();
    if (!content || isReadOnly || sendMutation.isPending || regenerateNarratorMutation.isPending) {
      return;
    }

    sendMutation.mutate({ content });
  }

  function handleChoiceSelect(choice: StoryChoice): void {
    if (isReadOnly || sendMutation.isPending || regenerateNarratorMutation.isPending) {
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

  function handleRegenerateDialogOpen(message: ChatMessage): void {
    regenerateNarratorMutation.reset();
    setRuntimeError(null);
    setRegeneratingMessage(message);
  }

  function handleRegenerateDialogClose(): void {
    if (regenerateNarratorMutation.isPending) {
      return;
    }

    regenerateNarratorMutation.reset();
    setRegeneratingMessage(null);
  }

  function handleRegenerateSubmit(instructions: string): void {
    if (regeneratingMessage === null || regenerateNarratorMutation.isPending) {
      return;
    }

    regenerateNarratorMutation.mutate({
      kind: 'regenerate',
      message: regeneratingMessage,
      instructions,
    });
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

  function handleSceneCheckpointsOpen(): void {
    sceneCheckpointReviewMutation.reset();
    setSceneCheckpointError(null);
    setIsSceneCheckpointsDialogOpen(true);
    void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
  }

  function handleSceneCheckpointsClose(): void {
    if (sceneCheckpointReviewMutation.isPending) {
      return;
    }

    sceneCheckpointReviewMutation.reset();
    setSceneCheckpointError(null);
    setIsSceneCheckpointsDialogOpen(false);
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

  function handleOpenCompletionReview(): void {
    if (pendingCompletionReview === null) {
      return;
    }

    setCompletionReview(pendingCompletionReview);
    setCompletionError(null);
    setIsCompletionDialogOpen(true);
  }

  return (
    <StorySessionScreenView
      composer={{
        draft,
        errorMessage: runtimeError?.message ?? null,
        isReadOnly,
        isSending: sendMutation.isPending || regenerateNarratorMutation.isPending,
        onDraftChange: setDraft,
        onSubmit: handleSubmit,
        playerRole,
      }}
      dialogs={{
        completion: {
          error: completionError,
          isApplying: applyCompletionMutation.isPending,
          isOpen: isCompletionDialogOpen,
          onApply: (payload) => applyCompletionMutation.mutate(payload),
          onClose: () => setIsCompletionDialogOpen(false),
          review: completionReview,
        },
        context: {
          isOpen: isContextDialogOpen,
          onClose: () => setIsContextDialogOpen(false),
          state: contextQuery.data ?? null,
        },
        debug: {
          message: debugMessage,
          messages,
          onApplySubjectiveProposal: (proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'apply', proposalId }),
          onClose: handleDebugClose,
          onRejectSubjectiveProposal: (proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'reject', proposalId }),
          subjectiveProposalError,
          subjectiveProposalPendingAction: subjectiveProposalReviewMutation.isPending
            ? (subjectiveProposalReviewMutation.variables?.action ?? null)
            : null,
          subjectiveProposalPendingProposalId: subjectiveProposalReviewMutation.isPending
            ? (subjectiveProposalReviewMutation.variables?.proposalId ?? null)
            : null,
        },
        role: {
          characters: charactersQuery.data ?? [],
          error: updatePlayerRoleMutation.isError
            ? toStorySessionUserFacingError(
                updatePlayerRoleMutation.error,
                'Не удалось обновить роль игрока.',
              ).message
            : null,
          isOpen: isRoleDialogOpen,
          isSaving: updatePlayerRoleMutation.isPending,
          onCancel: () => {
            setIsRoleDialogOpen(false);
            setRoleDraft(null);
          },
          onCharacterChange: handleRoleCharacterChange,
          onModeChange: handleRoleModeChange,
          onRoleChange: (patch) =>
            setRoleDraft((current) => (current === null ? current : { ...current, ...patch })),
          onSave: handleRoleSave,
          role: roleDraft,
        },
        regenerate: {
          error:
            regenerateNarratorMutation.isError &&
            regenerateNarratorMutation.variables?.kind === 'regenerate'
              ? toStorySessionUserFacingError(
                  regenerateNarratorMutation.error,
                  'Не удалось перегенерировать ответ.',
                ).message
              : null,
          isOpen: regeneratingMessage !== null,
          isSaving:
            regenerateNarratorMutation.isPending &&
            regenerateNarratorMutation.variables?.kind === 'regenerate',
          onClose: handleRegenerateDialogClose,
          onSubmit: handleRegenerateSubmit,
        },
        sceneCheckpoints: {
          checkpoints: sceneCheckpointsQuery.data ?? [],
          error: sceneCheckpointsQuery.isError
            ? toStorySessionUserFacingError(
                sceneCheckpointsQuery.error,
                'Не удалось загрузить сводки сцены.',
              ).message
            : null,
          isLoading: sceneCheckpointsQuery.isPending,
          isOpen: isSceneCheckpointsDialogOpen,
          isRefreshing: sceneCheckpointsQuery.isFetching,
          onApprove: (checkpointId) =>
            sceneCheckpointReviewMutation.mutate({ action: 'approve', checkpointId }),
          onClose: handleSceneCheckpointsClose,
          onExclude: (checkpointId) =>
            sceneCheckpointReviewMutation.mutate({ action: 'exclude', checkpointId }),
          onRegenerate: (checkpointId, instructions) =>
            sceneCheckpointReviewMutation.mutate({
              action: 'regenerate',
              checkpointId,
              instructions,
            }),
          onUpdate: (checkpointId, content) =>
            sceneCheckpointReviewMutation.mutate({ action: 'update', checkpointId, content }),
          reviewError: sceneCheckpointError?.message ?? null,
          reviewPendingAction: sceneCheckpointReviewMutation.isPending
            ? (sceneCheckpointReviewMutation.variables?.action ?? null)
            : null,
          reviewPendingCheckpointId: sceneCheckpointReviewMutation.isPending
            ? (sceneCheckpointReviewMutation.variables?.checkpointId ?? null)
            : null,
        },
        subjectiveInbox: {
          error: pendingSubjectiveProposalsQuery.isError
            ? toStorySessionUserFacingError(
                pendingSubjectiveProposalsQuery.error,
                'Не удалось загрузить ревью психики.',
              ).message
            : null,
          isLoading: pendingSubjectiveProposalsQuery.isPending,
          isOpen: isSubjectiveProposalInboxOpen,
          isRefreshing: pendingSubjectiveProposalsQuery.isFetching,
          onApply: (proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'apply', proposalId }),
          onClose: handleSubjectiveProposalInboxClose,
          onReject: (proposalId) =>
            subjectiveProposalReviewMutation.mutate({ action: 'reject', proposalId }),
          onSourceFilterChange: setSubjectiveProposalSourceFilter,
          proposals: pendingSubjectiveProposalsQuery.data ?? [],
          reviewError: subjectiveProposalError?.message ?? null,
          reviewPendingAction: subjectiveProposalReviewMutation.isPending
            ? (subjectiveProposalReviewMutation.variables?.action ?? null)
            : null,
          reviewPendingProposalId: subjectiveProposalReviewMutation.isPending
            ? (subjectiveProposalReviewMutation.variables?.proposalId ?? null)
            : null,
          sourceFilter: subjectiveProposalSourceFilter,
          storyEntityLabelById,
        },
        trace: {
          dialog:
            traceMessage !== null && isMessageTraceUiEnabled() ? (
              <MessageTraceDialog
                assistantMessageId={traceMessage.id}
                onClose={() => setTraceMessage(null)}
                sessionId={sessionId}
              />
            ) : null,
        },
      }}
      header={{
        canCompleteScene: !isReadOnly && sessionState.isPlayable,
        completionActionDisabled:
          !isReadOnly && sessionState.isPlayable
            ? sendMutation.isPending ||
              choicesMutation.isPending ||
              completeMutation.isPending ||
              regenerateNarratorMutation.isPending
            : applyCompletionMutation.isPending,
        contextActionDisabled: isContextActionDisabled,
        contextActionLabel,
        isRoleActionDisabled: isReadOnly || updatePlayerRoleMutation.isPending,
        lengthSignals,
        onCompleteScene: () => completeMutation.mutate(),
        onContextOpen: () => setIsContextDialogOpen(true),
        onOpenCodex: () => openOverlay('storyCodex'),
        onOpenCompletionReview: handleOpenCompletionReview,
        onRoleOpen: handleRoleDialogOpen,
        onSceneCheckpointsOpen: handleSceneCheckpointsOpen,
        onSubjectiveProposalInboxOpen: handleSubjectiveProposalInboxOpen,
        pendingCompletionReviewAvailable: pendingCompletionReview !== null,
        sceneCheckpointActionLabel,
        sceneCheckpointReviewCount,
        pendingSubjectiveProposalActionLabel,
        pendingSubjectiveProposalCount,
        playerRoleLabel: playerRole.playerRoleLabel,
        sessionPhase: sessionState.phase,
        title: session.title,
      }}
      transcript={{
        choicePendingForMessageId: choicesMutation.isPending
          ? (choicesMutation.variables?.id ?? null)
          : null,
        isLoading: messagesQuery.isPending,
        isReadOnly,
        latestAssistantId,
        messages,
        onGenerateChoices: (target) => choicesMutation.mutate(target),
        onOpenDebug: handleDebugOpen,
        onOpenTrace: setTraceMessage,
        onRegenerateNarratorTurn: handleRegenerateDialogOpen,
        onRetryNarratorTurn: (target) =>
          regenerateNarratorMutation.mutate({ kind: 'retry', message: target }),
        onSelectChoice: handleChoiceSelect,
        regeneratePendingForMessageId:
          regenerateNarratorMutation.isPending &&
          regenerateNarratorMutation.variables?.kind === 'regenerate'
            ? (regenerateNarratorMutation.variables.message.id ?? null)
            : null,
        retryPendingForMessageId:
          regenerateNarratorMutation.isPending &&
          regenerateNarratorMutation.variables?.kind === 'retry'
            ? (regenerateNarratorMutation.variables.message.id ?? null)
            : null,
      }}
    />
  );
}
