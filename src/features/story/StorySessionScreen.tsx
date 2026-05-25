import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Bug, CheckCircle2, RefreshCw, Route, Send, Sparkles, X } from 'lucide-react';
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
  getStoryCharacterAgentsDebug,
  getStoryChoiceGenerationDebug,
  getStoryChoicesFromMessage,
  getStoryMechanicsDebug,
  getStorySessionState,
  type SceneLengthSignals,
  type StoryChoice,
  type StorySession,
} from './story-session-model';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { StorySceneCompletionReviewDialog } from './StorySceneCompletionReviewDialog';
import { storyQueryKeys } from './story-query-keys';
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
type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;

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
  const [debugMessage, setDebugMessage] = useState<ChatMessage | null>(null);
  const [runtimeError, setRuntimeError] = useState<UserFacingError | null>(null);
  const [traceMessage, setTraceMessage] = useState<ChatMessage | null>(null);
  const queryKey = useMemo(() => storyQueryKeys.sessionMessagePages(sessionId), [sessionId]);
  const contextQueryKey = useMemo(
    () => storyQueryKeys.contextState(projectId, sessionId),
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
  const messages = useMemo(() => flattenMessagePages(messagesQuery.data), [messagesQuery.data]);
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
          <Button onClick={() => openOverlay('storyCodex')} variant="secondary">
            <BookOpen aria-hidden="true" size={16} />
            Открыть кодекс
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
                onOpenDebug={setDebugMessage}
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
            placeholder={isReadOnly ? 'Сцена завершена' : 'Что делает персонаж?'}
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
        <StoryDebugDialog message={debugMessage} onClose={() => setDebugMessage(null)} />
      ) : null}
      {isContextDialogOpen && contextQuery.data !== undefined ? (
        <ContextUsageDialog
          onClose={() => setIsContextDialogOpen(false)}
          state={contextQuery.data}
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

function StoryDebugDialog({
  message,
  onClose,
}: {
  readonly message: ChatMessage;
  readonly onClose: () => void;
}): JSX.Element {
  const mechanics = getStoryMechanicsDebug(message);
  const characterAgents = getStoryCharacterAgentsDebug(message);
  const choiceGeneration = getStoryChoiceGenerationDebug(message);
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
            {characterAgents ? <DebugRow label="characterAgents" value={characterAgents} /> : null}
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

function formatDebugValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  return JSON.stringify(value, null, 2);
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
