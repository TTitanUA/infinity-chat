import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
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
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { IpcRequest, StoryStreamEvent, UserFacingError } from '@shared/ipc';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  getSceneLengthSignals,
  getStoryAmbientNudge,
  getStoryCompletionReviewFromSession,
  getStorySessionState,
  type StoryChoice,
  type StorySession,
} from './story-session-model';
import { StorySessionScreenView } from './session/StorySessionScreenView';
import {
  replaceStoryRuntimeTurnBranch,
  upsertExistingStoryRuntimeMessage,
  upsertStoryRuntimeAssistantMessage,
  upsertStoryRuntimeTurnMessages,
} from './session/story-session-message-cache';
import { toStorySessionUserFacingError } from './session/story-session-screen-errors';
import {
  filterScenePlayerRoleCharacters,
  getScenePlayerRole,
  getSceneActorTuning,
  getSceneNpcActorEntityIds,
  type ScenePlayerRoleDraft,
} from './session/story-scene-player-role';
import {
  getSceneDirection,
  getSceneDirectionSummaryLabel,
  parseSceneToneTags,
  toSceneDirectionFormDraft,
  type SceneDirectionFormDraft,
} from './session/story-scene-direction';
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
  onBackToProject,
  onOpenCompletionReviewPage,
  projectId,
  session,
  sessionId,
}: {
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onOpenCompletionReviewPage?: (() => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly session: StorySession;
  readonly sessionId: string;
}) {
  const queryClient = useQueryClient();
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [sessionOverride, setSessionOverride] = useState<StorySession | null>(null);
  const [draft, setDraft] = useState('');
  // «Стоп»: помечаем, что текущий ход остановлен пользователем, чтобы его reject трактовать как
  // отмену (вернуть действие в поле ввода, не показывать ошибку), а не как сбой.
  const cancelRequestedRef = useRef(false);
  // Проза дострочена (stream 'completed'), но RPC хода ещё в полёте — идёт фоновое извлечение
  // состояния/психики (9a/9b). Нужен флаг, чтобы показать это вместо «немого» блока ввода (#4).
  const [proseStreamSettled, setProseStreamSettled] = useState(false);
  const [isContextDialogOpen, setIsContextDialogOpen] = useState(false);
  const [isRoleDialogOpen, setIsRoleDialogOpen] = useState(false);
  const [roleDraft, setRoleDraft] = useState<ScenePlayerRoleDraft | null>(null);
  const [isDirectionDialogOpen, setIsDirectionDialogOpen] = useState(false);
  const [directionDraft, setDirectionDraft] = useState<SceneDirectionFormDraft | null>(null);
  const [isModelDialogOpen, setIsModelDialogOpen] = useState(false);
  const [isNpcSamplingDialogOpen, setIsNpcSamplingDialogOpen] = useState(false);
  const [isSceneControlDialogOpen, setIsSceneControlDialogOpen] = useState(false);
  const [debugMessage, setDebugMessage] = useState<ChatMessage | null>(null);
  const [regeneratingMessage, setRegeneratingMessage] = useState<ChatMessage | null>(null);
  const [editingUserMessage, setEditingUserMessage] = useState<ChatMessage | null>(null);
  const [isSceneCheckpointsDialogOpen, setIsSceneCheckpointsDialogOpen] = useState(false);
  // Откат сцены к подготовке: confirm-модалка + ошибка RPC внутри неё
  // (00plans/story-scene-reset-redesign-plan.md).
  const [isResetSceneDialogOpen, setIsResetSceneDialogOpen] = useState(false);
  const [resetSceneError, setResetSceneError] = useState<UserFacingError | null>(null);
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
  const projectConfigurationQueryKey = useMemo(
    () => ['story-session', 'project-configuration', projectId] as const,
    [projectId],
  );
  const currentSession = sessionOverride?.id === session.id ? sessionOverride : session;
  const sessionState = useMemo(() => getStorySessionState(currentSession), [currentSession]);
  const storedCompletionReview = useMemo(
    () => getStoryCompletionReviewFromSession(currentSession),
    [currentSession],
  );
  const pendingCompletionReview =
    storedCompletionReview?.status === 'pending' ? storedCompletionReview : null;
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
        // Стоп-гэп (Fix 5, 00plans/story-fixes-plan.md): страница 100 сообщений (≈50 ходов), пока
        // не починена догрузка старых страниц (fetchNextPage не вызывается — Fix 4). Сцены длиннее
        // 50 ходов всё ещё обрежутся началом; полноценное решение — Fix 4.
        limit: 100,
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
  const projectConfigurationQuery = useQuery({
    queryKey: projectConfigurationQueryKey,
    queryFn: () => window.infinity.projects.getConfiguration({ projectId }),
  });
  const projectProviderId = projectConfigurationQuery.data?.providerId ?? null;
  const providerSelectionsQuery = useQuery({
    enabled: typeof projectProviderId === 'string',
    queryKey: ['story-session', 'provider-selections', projectProviderId] as const,
    queryFn: () =>
      window.infinity.models.getProviderSelections({ providerId: projectProviderId ?? '' }),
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
  // Fix 4: догрузка более ранних страниц транскрипта (у верха скролла). fetchNextPage дедупится
  // React Query, поэтому обёртка тривиальна — как в чате (ChatScreen.handleLoadOlder).
  const { fetchNextPage } = messagesQuery;
  const handleLoadOlder = useCallback((): void => {
    void fetchNextPage();
  }, [fetchNextPage]);
  const playerRole = useMemo(() => getScenePlayerRole(currentSession), [currentSession]);
  // Список НПС для настроек генерации = НПС-каст ТЕКУЩЕЙ сцены (актёры ai-personal из подготовки —
  // тот же источник, что и рантайм хода), а не весь ростер проекта. Хранятся настройки проектно
  // (chat_key story-npc-<id>): применяются к НПС в любой сцене, но показываем только участников этой.
  const samplingNpcs = useMemo(() => {
    const labelByEntityId = new Map(
      (charactersQuery.data ?? []).map((character) => [character.id, character.label] as const),
    );

    return getSceneNpcActorEntityIds(currentSession).map((entityId) => {
      const tuning = getSceneActorTuning(currentSession, entityId);

      return {
        entityId,
        label: labelByEntityId.get(entityId) ?? storyEntityLabelById.get(entityId) ?? entityId,
        initiative: tuning.initiative,
        voice: tuning.voice,
      };
    });
  }, [currentSession, charactersQuery.data, storyEntityLabelById]);
  // Имена для @-автодополнения в композере: сначала каст текущей сцены (релевантнее всего), затем
  // роль игрока, затем остальной ростер проекта. Дедуп и фильтр по регистру — в модели меншена.
  const mentionNames = useMemo(() => {
    const names = samplingNpcs.map((npc) => npc.label);

    if (playerRole.playerRoleLabel.trim().length > 0) {
      names.push(playerRole.playerRoleLabel);
    }

    for (const character of charactersQuery.data ?? []) {
      names.push(character.label);
    }

    return names;
  }, [samplingNpcs, playerRole.playerRoleLabel, charactersQuery.data]);
  const sceneDirection = useMemo(() => getSceneDirection(currentSession), [currentSession]);
  const lengthSignals = useMemo(
    () =>
      getSceneLengthSignals(messages, currentSession, {
        hasMoreOlder: messagesQuery.hasNextPage,
      }),
    [messages, currentSession, messagesQuery.hasNextPage],
  );
  const latestAssistantId =
    messages
      .filter((message) => message.role === 'assistant' && message.status === 'complete')
      .at(-1)?.id ?? null;
  // Последний завершённый ход игрока — единственный, который можно править+перегенерировать.
  const latestUserId =
    messages
      .filter((message) => message.role === 'user' && message.status === 'complete')
      .at(-1)?.id ?? null;
  // B4/А3: «кипящий» НПС из последнего хода рассказчика → подсветка на кнопке «переждать» (бейдж).
  const advanceHintLabel = useMemo(() => {
    if (latestAssistantId === null) {
      return null;
    }

    const latest = messages.find((message) => message.id === latestAssistantId);

    return latest ? (getStoryAmbientNudge(latest)?.label ?? null) : null;
  }, [messages, latestAssistantId]);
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
  const handleStreamFinalEvent = useCallback(
    (event: StoryStreamEvent): void => {
      invalidateContextState();
      // Проза дописана — дальше сервер ещё дожимает извлечение (RPC резолвится позже). Показываем
      // «обновляю состояние сцены», чтобы блок ввода не выглядел беспричинным.
      if (event.type === 'completed') {
        setProseStreamSettled(true);
      }
    },
    [invalidateContextState],
  );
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
      cancelRequestedRef.current = false;
      setProseStreamSettled(false);
      setRuntimeError(null);
      setDraft('');
    },
    onError: (error, variables) => {
      if (cancelRequestedRef.current) {
        // «Стоп»: сервер откатил ход целиком — возвращаем действие в поле ввода и подтягиваем
        // актуальную историю (удалённые сообщения исчезнут), без сообщения об ошибке.
        cancelRequestedRef.current = false;
        setDraft(variables.content);
        void queryClient.invalidateQueries({ queryKey });
        invalidateContextState();
        return;
      }

      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось отправить действие.'));
    },
    onSuccess: (result) => {
      cancelRequestedRef.current = false;
      setRuntimeError(null);
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertStoryRuntimeTurnMessages(current, result),
      );
    },
  });
  const cancelTurnMutation = useMutation({
    mutationFn: () => window.infinity.storyRuntime.cancelTurn({ projectId, sessionId }),
  });
  // B4/А1: ambient-ход — сцена движется сама, без реплики игрока. Синхронный RPC (не стрим): по
  // завершении апсертим синтетическое user-сообщение (turnKind:'autonomous', рендерится разделителем
  // «время идёт») + прозу нарратора, как обычный ход. Гейт «есть НПС-актёры» — на сервере (прекек до
  // создания сообщения) и в UI (кнопку показываем только при samplingNpcs).
  const advanceSceneMutation = useMutation({
    mutationFn: () => window.infinity.storyRuntime.advanceScene({ projectId, sessionId }),
    onMutate: () => {
      setRuntimeError(null);
    },
    onError: (error) => {
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось продвинуть сцену.'));
    },
    onSuccess: (data) => {
      setRuntimeError(null);
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertStoryRuntimeTurnMessages(current, data.result),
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
    onMutate: () => {
      setProseStreamSettled(false);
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
  const editTurnMutation = useMutation({
    mutationFn: (input: { readonly message: ChatMessage; readonly content: string }) =>
      window.infinity.storyRuntime.rollbackToMessage({
        projectId,
        sessionId,
        targetUserMessageId: input.message.id,
        content: input.content,
      }),
    onMutate: () => {
      setProseStreamSettled(false);
    },
    onError: (error) => {
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось перегенерировать ход.'));
    },
    onSuccess: (result) => {
      setRuntimeError(null);
      setEditingUserMessage(null);
      invalidateContextState();
      void queryClient.invalidateQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      void queryClient.invalidateQueries({ queryKey: sceneCheckpointsQueryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        replaceStoryRuntimeTurnBranch(current, result),
      );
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
  const updateSceneDirectionMutation = useMutation({
    mutationFn: (nextDirection: SceneDirectionFormDraft) =>
      window.infinity.storyScenes.updateSceneDirection({
        projectId,
        sessionId,
        tempo: nextDirection.tempo,
        toneTags: parseSceneToneTags(nextDirection.toneTagsText),
        notes: nextDirection.notes.trim(),
        maxReactors: nextDirection.maxReactors,
      }),
    onError: (error) => {
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось обновить тон и темп сцены.'));
    },
    onSuccess: (updatedSession) => {
      setRuntimeError(null);
      setIsDirectionDialogOpen(false);
      setDirectionDraft(null);
      updateSessionCache(updatedSession);
      invalidateContextState();
    },
  });
  // Откат живой сцены к подготовке (00plans/story-scene-reset-redesign-plan.md): сервер чистит
  // ходы/память/сводки/состояние и возвращает сессию в фазе draft.
  const resetSceneMutation = useMutation({
    mutationFn: () => window.infinity.storyScenes.resetGenerated({ projectId, sessionId }),
    onMutate: () => {
      setResetSceneError(null);
    },
    onError: (error) => {
      setResetSceneError(
        toStorySessionUserFacingError(error, 'Не удалось откатить сцену к подготовке.'),
      );
    },
    onSuccess: (resetSession) => {
      setResetSceneError(null);
      // Пишем draft-сессию в кэш гейта (StoryProjectSessionGate по фазе сам отрисует экран
      // подготовки на этом же роуте — явная навигация не нужна) и выбрасываем кэши хода этой
      // сцены, чтобы после нового запуска не всплыли транскрипт/сводки/пульт из старой жизни.
      updateSessionCache(resetSession);
      queryClient.removeQueries({ queryKey });
      queryClient.removeQueries({ queryKey: contextQueryKey });
      queryClient.removeQueries({ queryKey: sceneCheckpointsQueryKey });
      queryClient.removeQueries({ queryKey: pendingSubjectiveProposalsQueryKey });
      queryClient.removeQueries({ queryKey: ['story-scene-control-live', sessionId] });
      queryClient.removeQueries({
        queryKey: ['story-scene-control-memory', projectId, sessionId],
      });
      setIsResetSceneDialogOpen(false);
    },
  });
  const updateProjectModelMutation = useMutation({
    mutationFn: (chatModelId: string) => {
      const configuration = projectConfigurationQuery.data;

      if (configuration === undefined) {
        throw new Error('Конфигурация проекта ещё не загружена.');
      }

      return window.infinity.projects.updateConfiguration({ ...configuration, chatModelId });
    },
    onError: (error) => {
      setRuntimeError(toStorySessionUserFacingError(error, 'Не удалось сменить модель проекта.'));
    },
    onSuccess: (configuration) => {
      setRuntimeError(null);
      setIsModelDialogOpen(false);
      queryClient.setQueryData(projectConfigurationQueryKey, configuration);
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
    onFinalEvent: handleStreamFinalEvent,
    projectId,
    queryClient,
    queryKey,
    sessionId,
  });

  // Любой ход в полёте (отправка/перегенерация/правка/варианты/ambient) — блокируем конкурентные действия.
  const isTurnBusy =
    sendMutation.isPending ||
    regenerateNarratorMutation.isPending ||
    editTurnMutation.isPending ||
    choicesMutation.isPending ||
    advanceSceneMutation.isPending;
  // Фаза фонового извлечения: проза уже дописана (stream 'completed'), но RPC хода ещё дожимает
  // 9a/9b. Показываем это в композере, а не «немой» блок (#4).
  const isFinalizingTurn =
    proseStreamSettled &&
    (sendMutation.isPending ||
      regenerateNarratorMutation.isPending ||
      editTurnMutation.isPending);

  function handleSubmit(): void {
    const content = draft.trim();
    if (!content || isReadOnly || isTurnBusy) {
      return;
    }

    sendMutation.mutate({ content });
  }

  function handleAdvanceScene(): void {
    // «Переждать» — двигаем сцену без реплики игрока (НПС действуют по своей повестке). Черновик в
    // поле не трогаем: игрок может дописать реакцию после того, как посмотрит ambient-ход.
    if (isReadOnly || isTurnBusy) {
      return;
    }

    advanceSceneMutation.mutate();
  }

  function handleChoiceSelect(choice: StoryChoice): void {
    if (isReadOnly || isTurnBusy) {
      return;
    }

    sendMutation.mutate({
      content: choice.actionText,
      selectedChoiceId: choice.id,
    });
  }

  function handleCancelTurn(): void {
    // «Стоп» в композере — для активного хода игрока (sendTurn). Сервер обрывает модель и полностью
    // откатывает ход; reject обработается как отмена в sendMutation.onError.
    if (!sendMutation.isPending || cancelTurnMutation.isPending) {
      return;
    }

    cancelRequestedRef.current = true;
    cancelTurnMutation.mutate();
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

  function handleEditTurnOpen(message: ChatMessage): void {
    if (isTurnBusy) {
      return;
    }

    editTurnMutation.reset();
    setRuntimeError(null);
    setEditingUserMessage(message);
  }

  function handleEditTurnClose(): void {
    if (editTurnMutation.isPending) {
      return;
    }

    editTurnMutation.reset();
    setEditingUserMessage(null);
  }

  function handleEditTurnSubmit(content: string): void {
    if (editingUserMessage === null || editTurnMutation.isPending) {
      return;
    }

    editTurnMutation.mutate({ message: editingUserMessage, content });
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

  function handleResetSceneOpen(): void {
    resetSceneMutation.reset();
    setResetSceneError(null);
    setIsResetSceneDialogOpen(true);
  }

  function handleResetSceneCancel(): void {
    if (resetSceneMutation.isPending) {
      return;
    }

    resetSceneMutation.reset();
    setResetSceneError(null);
    setIsResetSceneDialogOpen(false);
  }

  function handleResetSceneConfirm(): void {
    // Тот же гейт, что и на кнопке тулбара: read-only/сбор итогов/ход в полёте — откат запрещён.
    if (isReadOnly || sessionState.isCompleting || isTurnBusy || resetSceneMutation.isPending) {
      return;
    }

    resetSceneMutation.mutate();
  }

  function handleRoleDialogOpen(): void {
    setRoleDraft(playerRole);
    setIsRoleDialogOpen(true);
  }

  function handleRoleCharacterChange(characterId: string): void {
    const character = charactersQuery.data?.find((item) => item.id === characterId);

    setRoleDraft((current) => {
      const base = current ?? playerRole;

      if (!characterId) {
        return {
          ...base,
          playerRoleEntityId: null,
          playerRoleLabel: 'Режиссер',
          playerRoleMode: 'director',
        };
      }

      return {
        ...base,
        playerRoleEntityId: characterId,
        playerRoleLabel: character?.label ?? base.playerRoleLabel,
        playerRoleMode: 'character',
      };
    });
  }

  function handleRoleSave(): void {
    if (roleDraft === null || isReadOnly || updatePlayerRoleMutation.isPending) {
      return;
    }

    updatePlayerRoleMutation.mutate(roleDraft);
  }

  function handleDirectionDialogOpen(): void {
    setDirectionDraft(toSceneDirectionFormDraft(sceneDirection));
    setIsDirectionDialogOpen(true);
  }

  function handleDirectionSave(): void {
    if (directionDraft === null || isReadOnly || updateSceneDirectionMutation.isPending) {
      return;
    }

    updateSceneDirectionMutation.mutate(directionDraft);
  }

  function handleOpenCompletionReview(): void {
    // Посекционный сбор завершения: во время сбора (completing) и до его старта (playing) ревью ещё
    // не существует, но экран завершения должен оставаться достижимым — сам разрулит, что показать
    // (интро сбора / прогресс секций / степ-редактор). Совместимость: любое сохранённое ревью
    // (pending или applied) по-прежнему открывается независимо от фазы.
    if (
      storedCompletionReview === null &&
      sessionState.phase !== 'completing' &&
      sessionState.phase !== 'playing'
    ) {
      return;
    }

    void onOpenCompletionReviewPage?.();
  }

  // «Завершить сцену»: больше не запускает RPC — сразу переходит на экран завершения, который сам
  // запускает и ведёт посекционный сбор (00plans/story-completion-gathering-plan.md).
  function handleCompleteScene(): void {
    void onOpenCompletionReviewPage?.();
  }

  const projectChatModels = (providerSelectionsQuery.data?.selectedModels ?? []).filter(
    (model) => model.modelType === 'chat',
  );
  const currentProjectModelId = projectConfigurationQuery.data?.chatModelId ?? null;
  const currentProjectModelLabel =
    projectChatModels.find((model) => model.id === currentProjectModelId)?.displayName ??
    'не выбрана';
  const isModelActionDisabled =
    projectConfigurationQuery.isPending ||
    providerSelectionsQuery.isPending ||
    updateProjectModelMutation.isPending ||
    projectChatModels.length === 0;

  return (
    <StorySessionScreenView
      composer={{
        // B4/А3: подсветка «кипящего» НПС на кнопке «переждать» (или null — обычный вид).
        advanceHintLabel,
        // B4/А1: «переждать» доступно только когда в сцене есть НПС-актёры (ai-personal) — иначе
        // двигать сцену ambient-ходом некому (тот же гейт, что серверный hasStoryAiPersonalActors).
        canAdvanceScene: samplingNpcs.length > 0,
        draft,
        errorMessage: runtimeError?.message ?? null,
        isAdvancing: advanceSceneMutation.isPending,
        isCancelling: cancelTurnMutation.isPending,
        isCompleting: sessionState.isCompleting,
        isFinalizing: isFinalizingTurn,
        isReadOnly,
        isSending:
          sendMutation.isPending ||
          regenerateNarratorMutation.isPending ||
          editTurnMutation.isPending,
        mentionNames,
        onAdvanceScene: handleAdvanceScene,
        onCancel: handleCancelTurn,
        onDraftChange: setDraft,
        onOpenCompletionReview: handleOpenCompletionReview,
        onSubmit: handleSubmit,
        playerRole,
      }}
      dialogs={{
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
          // Только состав сцены (не весь ростер проекта): сервер отклоняет роль-персонажа вне
          // участников, см. filterScenePlayerRoleCharacters.
          characters: filterScenePlayerRoleCharacters(currentSession, charactersQuery.data ?? []),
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
          onRoleChange: (patch) =>
            setRoleDraft((current) => (current === null ? current : { ...current, ...patch })),
          onSave: handleRoleSave,
          role: roleDraft,
        },
        direction: {
          direction: directionDraft,
          error: updateSceneDirectionMutation.isError
            ? toStorySessionUserFacingError(
                updateSceneDirectionMutation.error,
                'Не удалось обновить тон и темп сцены.',
              ).message
            : null,
          isOpen: isDirectionDialogOpen,
          isSaving: updateSceneDirectionMutation.isPending,
          onCancel: () => {
            setIsDirectionDialogOpen(false);
            setDirectionDraft(null);
          },
          onDirectionChange: (patch) =>
            setDirectionDraft((current) => (current === null ? current : { ...current, ...patch })),
          onSave: handleDirectionSave,
        },
        model: {
          currentModelId: currentProjectModelId,
          isOpen: isModelDialogOpen,
          isSaving: updateProjectModelMutation.isPending,
          models: providerSelectionsQuery.data?.selectedModels ?? [],
          onClose: () => setIsModelDialogOpen(false),
          onSelect: (modelId) => updateProjectModelMutation.mutate(modelId),
        },
        npcSampling: {
          isOpen: isNpcSamplingDialogOpen,
          npcs: samplingNpcs,
          onClose: () => setIsNpcSamplingDialogOpen(false),
          projectId,
        },
        sceneControl: {
          isOpen: isSceneControlDialogOpen,
          npcs: samplingNpcs,
          onCastChanged: updateSessionCache,
          onClose: () => setIsSceneControlDialogOpen(false),
          playerRoleEntityId: playerRole.playerRoleEntityId,
          projectId,
          sessionId,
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
        resetScene: {
          error: resetSceneError?.message ?? null,
          isOpen: isResetSceneDialogOpen,
          isResetting: resetSceneMutation.isPending,
          onCancel: handleResetSceneCancel,
          onConfirm: handleResetSceneConfirm,
        },
        editTurn: {
          error: editTurnMutation.isError
            ? toStorySessionUserFacingError(
                editTurnMutation.error,
                'Не удалось перегенерировать ход.',
              ).message
            : null,
          initialContent: editingUserMessage?.content ?? '',
          isOpen: editingUserMessage !== null,
          isSaving: editTurnMutation.isPending,
          onClose: handleEditTurnClose,
          onSubmit: handleEditTurnSubmit,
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
              regenerateNarratorMutation.isPending ||
              editTurnMutation.isPending
            : false,
        contextActionDisabled: isContextActionDisabled,
        contextActionLabel,
        isRoleActionDisabled: isReadOnly || updatePlayerRoleMutation.isPending,
        lengthSignals,
        onBackToProject:
          onBackToProject === undefined
            ? undefined
            : () => {
                void onBackToProject();
              },
        onCompleteScene: handleCompleteScene,
        onContextOpen: () => setIsContextDialogOpen(true),
        onOpenCodex: () => openOverlay('storyCodex'),
        onOpenCompletionReview: handleOpenCompletionReview,
        onRoleOpen: handleRoleDialogOpen,
        onSceneCheckpointsOpen: handleSceneCheckpointsOpen,
        onSubjectiveProposalInboxOpen: handleSubjectiveProposalInboxOpen,
        completionReviewAvailable: storedCompletionReview !== null,
        isDirectionActionDisabled: isReadOnly || updateSceneDirectionMutation.isPending,
        onDirectionOpen: handleDirectionDialogOpen,
        sceneDirectionLabel: getSceneDirectionSummaryLabel(sceneDirection),
        isModelActionDisabled,
        isNpcSamplingActionDisabled: false,
        // Откат к подготовке: недоступен на завершённой сцене, во время сбора итогов, пока ход в
        // полёте и пока сам откат выполняется.
        isResetSceneActionDisabled:
          isReadOnly || sessionState.isCompleting || isTurnBusy || resetSceneMutation.isPending,
        isSceneControlActionDisabled: false,
        modelActionLabel: currentProjectModelLabel,
        onModelOpen: () => setIsModelDialogOpen(true),
        onNpcSamplingOpen: () => setIsNpcSamplingDialogOpen(true),
        onResetSceneOpen: handleResetSceneOpen,
        onSceneControlOpen: () => setIsSceneControlDialogOpen(true),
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
        canLoadOlder: messagesQuery.hasNextPage,
        choicePendingForMessageId: choicesMutation.isPending
          ? (choicesMutation.variables?.id ?? null)
          : null,
        editPendingForMessageId: editTurnMutation.isPending
          ? (editTurnMutation.variables?.message.id ?? null)
          : null,
        isLoading: messagesQuery.isPending,
        isLoadingOlder: messagesQuery.isFetchingNextPage,
        isReadOnly,
        isTurnBusy,
        onLoadOlder: handleLoadOlder,
        latestAssistantId,
        latestUserId,
        messages,
        onEditUserTurn: handleEditTurnOpen,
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
