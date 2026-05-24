import type { CSSProperties, JSX } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Brain, FileText, Search, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { selectActiveOverlay, useUiStore } from '@app/state';
import { FileUploadOverlay } from '@features/files';
import { ProjectSettingsOverlay } from '@features/projects/ProjectSettingsOverlay';
import type { ChatStreamEvent, IpcResponse, UserFacingError } from '@shared/ipc';
import {
  Button,
  FormActions,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import {
  applyRollbackToMessagePages,
  flattenMessagePages,
  seedMessageWindow,
  type MessagePage,
  type MessagePagesData,
  upsertMessageIntoPages,
} from './chat-message-pages';
import { formatContextPercent } from './chat-context-state-model';
import { chatQueryKeys } from './chat-query-keys';
import { ChatComposer } from './ChatComposer';
import { ChatMessageList } from './ChatMessageList';
import { ChatSearchOverlay } from './ChatSearchOverlay';
import { ContextUsageDialog } from './ContextUsageDialog';
import { MessageTraceDialog } from './MessageTraceDialog';
import { MessageEditorDialog } from './MessageEditorDialog';
import { SessionModelDialog } from './SessionModelDialog';
import type { ChatMessage } from './chat-message-model';
import { mergeChatStreamEvent, mergeMessage } from './chat-message-model';
import { isMessageTraceUiEnabled } from './message-trace-ui';
import { selectRollbackTarget, useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type ChatScreenProps = {
  readonly highlightedMessageId?: string | null;
  readonly navigateToSessionMessage?:
    | ((messageId: string, sessionId: string) => Promise<void> | void)
    | undefined;
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onProjectDeleted?: (() => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

export function ChatScreen({
  highlightedMessageId = null,
  navigateToSessionMessage,
  onBackToProject,
  onProjectDeleted,
  projectId,
  sessionId,
}: ChatScreenProps): JSX.Element {
  return (
    <ChatScreenBody
      highlightedMessageId={highlightedMessageId}
      key={`${projectId}:${sessionId}`}
      navigateToSessionMessage={navigateToSessionMessage}
      onBackToProject={onBackToProject}
      onProjectDeleted={onProjectDeleted}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}

function ChatScreenBody({
  highlightedMessageId: routedHighlightedMessageId = null,
  navigateToSessionMessage,
  onBackToProject,
  onProjectDeleted,
  projectId,
  sessionId,
}: ChatScreenProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handledRoutedMessageIdRef = useRef<string | null>(null);
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const clearDraft = useChatUiStore((state) => state.clearDraft);
  const clearMessageStreaming = useChatUiStore((state) => state.clearMessageStreaming);
  const clearRollbackTarget = useChatUiStore((state) => state.clearRollbackTarget);
  const markMessageStreaming = useChatUiStore((state) => state.markMessageStreaming);
  const rollbackTarget = useChatUiStore(selectRollbackTarget(sessionId));
  const setDraft = useChatUiStore((state) => state.setDraft);
  const setRollbackTarget = useChatUiStore((state) => state.setRollbackTarget);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [deletingAssistantMessage, setDeletingAssistantMessage] = useState<ChatMessage | null>(
    null,
  );
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [isContextDialogOpen, setIsContextDialogOpen] = useState(false);
  const [isSessionModelDialogOpen, setIsSessionModelDialogOpen] = useState(false);
  const [isSessionPromptEditorOpen, setIsSessionPromptEditorOpen] = useState(false);
  const [jumpToMessageId, setJumpToMessageId] = useState<string | null>(null);
  const [regeneratingMessage, setRegeneratingMessage] = useState<ChatMessage | null>(null);
  const [runtimeError, setRuntimeError] = useState<UserFacingError | null>(null);
  const [traceMessage, setTraceMessage] = useState<ChatMessage | null>(null);
  const queryKey = useMemo(() => chatQueryKeys.sessionMessagePages(sessionId), [sessionId]);
  const contextQueryKey = useMemo(
    () => ['chat-context-state', projectId, sessionId] as const,
    [projectId, sessionId],
  );
  const projectConfigurationQueryKey = useMemo(
    () => ['project-configuration', projectId] as const,
    [projectId],
  );
  const sessionQueryKey = useMemo(() => ['chat-session', sessionId] as const, [sessionId]);
  const invalidateContextState = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: contextQueryKey });
  }, [contextQueryKey, queryClient]);
  const invalidateMessagesAndContext = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey });
    invalidateContextState();
  }, [invalidateContextState, queryClient, queryKey]);

  const messagesQuery = useInfiniteQuery<
    MessagePage,
    Error,
    MessagePagesData,
    typeof queryKey,
    number | undefined
  >({
    queryKey,
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) => {
      const page = await window.infinity.messages.listPage({
        sessionId,
        limit: 50,
        ...(pageParam === undefined ? {} : { beforeOrderIndex: pageParam }),
      });
      const current = queryClient.getQueryData<MessagePagesData>(queryKey);
      const currentMessages = flattenMessagePages(current);
      const historyMessageIds = new Set(page.messages.map((historyMessage) => historyMessage.id));
      const activeStreamingRows = getActiveStreamingRows({
        current: currentMessages,
        excludedMessageIds: historyMessageIds,
        projectId,
        sessionId,
      });

      clearCanonicalStreamingMarkers({ history: page.messages, sessionId });

      return activeStreamingRows.reduce<MessagePage>(mergeMessageIntoPage, page);
    },
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMoreBefore && lastPage.pageInfo.oldestOrderIndex !== null
        ? lastPage.pageInfo.oldestOrderIndex
        : undefined,
  });
  const sessionQuery = useQuery({
    enabled: isSessionPromptEditorOpen,
    queryKey: sessionQueryKey,
    queryFn: () => window.infinity.sessions.get({ id: sessionId }),
  });
  const contextQuery = useQuery({
    queryKey: contextQueryKey,
    queryFn: () => window.infinity.chatRuntime.getContextState({ projectId, sessionId }),
  });
  const projectConfigurationQuery = useQuery({
    queryKey: projectConfigurationQueryKey,
    queryFn: () => window.infinity.projects.getConfiguration({ projectId }),
  });
  const providerSelectionsQuery = useQuery({
    enabled: typeof projectConfigurationQuery.data?.providerId === 'string',
    queryKey: ['provider-selections', projectConfigurationQuery.data?.providerId] as const,
    queryFn: () =>
      window.infinity.models.getProviderSelections({
        providerId: projectConfigurationQuery.data?.providerId ?? '',
      }),
  });
  const messages = useMemo(() => flattenMessagePages(messagesQuery.data), [messagesQuery.data]);
  const contextPercent = formatContextPercent(contextQuery.data);
  const providerModels = providerSelectionsQuery.data?.selectedModels ?? [];
  const currentModelId =
    contextQuery.data?.model.id ?? projectConfigurationQuery.data?.chatModelId ?? null;
  const modelLabel =
    contextQuery.data?.model.displayName ??
    providerModels.find((model) => model.id === projectConfigurationQuery.data?.chatModelId)
      ?.displayName ??
    t('composer.modelUnavailable');

  const sendMutation = useMutation({
    mutationFn: (content: string) =>
      window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId,
        content,
      }),
    onError: (error) => {
      setRuntimeError(toUserFacingError(error, t('chat.sendError')));
    },
    onSuccess: (result) => {
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertMessageIntoPages(
          upsertMessageIntoPages(current, result.userMessage),
          result.assistantMessage,
        ),
      );
      clearMessageStreaming(sessionId, result.assistantMessage.id);
      invalidateContextState();
    },
  });
  const updateSessionPromptMutation = useMutation({
    mutationFn: (systemPrompt: string) =>
      window.infinity.sessions.update({
        id: sessionId,
        settings: {
          prompts: {
            systemPrompt,
          },
        },
      }),
    onSuccess: (session) => {
      queryClient.setQueryData(sessionQueryKey, session);
      invalidateContextState();
      setIsSessionPromptEditorOpen(false);
    },
  });
  const updateSessionModelMutation = useMutation({
    mutationFn: (chatModelId: string) =>
      window.infinity.sessions.update({
        id: sessionId,
        settings: {
          model: {
            chatModelId,
          },
        },
      }),
    onSuccess: (session) => {
      queryClient.setQueryData(sessionQueryKey, session);
      invalidateContextState();
      setIsSessionModelDialogOpen(false);
    },
  });
  const updateMessageMutation = useMutation({
    mutationFn: (input: { readonly id: string; readonly content: string }) =>
      window.infinity.messages.update({
        id: input.id,
        sessionId,
        content: input.content,
      }),
    onSuccess: (message) => {
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertMessageIntoPages(current, message),
      );
      invalidateContextState();
      setEditingMessage(null);
    },
  });
  const deleteAssistantMutation = useMutation({
    mutationFn: (message: ChatMessage) =>
      window.infinity.messages.delete({
        id: message.id,
        sessionId,
      }),
    onSuccess: () => {
      invalidateMessagesAndContext();
      setDeletingAssistantMessage(null);
    },
  });
  const rollbackMutation = useMutation({
    mutationFn: (content: string) => {
      if (rollbackTarget === null) {
        throw new Error('Rollback target is not selected.');
      }

      return window.infinity.chatRuntime.rollbackToMessage({
        projectId,
        sessionId,
        targetUserMessageId: rollbackTarget.messageId,
        content,
      });
    },
    onError: (error) => {
      invalidateMessagesAndContext();
      setRuntimeError(toUserFacingError(error, t('chat.sendError')));
    },
    onSuccess: (result) => {
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertMessageIntoPages(
          upsertMessageIntoPages(current, result.userMessage),
          result.assistantMessage,
        ),
      );
      clearDraft(sessionId);
      clearRollbackTarget(sessionId);
      clearMessageStreaming(sessionId, result.assistantMessage.id);
      invalidateMessagesAndContext();
    },
  });
  const regenerateMutation = useMutation({
    mutationFn: (input: { readonly assistantMessageId: string; readonly instructions: string }) =>
      window.infinity.chatRuntime.regenerateAssistantMessage({
        projectId,
        sessionId,
        assistantMessageId: input.assistantMessageId,
        instructions: input.instructions,
      }),
    onError: (error) => {
      invalidateMessagesAndContext();
      setRuntimeError(toUserFacingError(error, t('chat.sendError')));
    },
    onSuccess: (result) => {
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        upsertMessageIntoPages(
          upsertMessageIntoPages(current, result.userMessage),
          result.assistantMessage,
        ),
      );
      clearDraft(sessionId);
      clearRollbackTarget(sessionId);
      clearMessageStreaming(sessionId, result.assistantMessage.id);
      setRegeneratingMessage(null);
      invalidateMessagesAndContext();
    },
  });
  const messageActions = useMemo(
    () => ({
      onDeleteAssistant: (message: ChatMessage) => {
        deleteAssistantMutation.reset();
        setDeletingAssistantMessage(message);
      },
      onEditMessage: (message: ChatMessage) => {
        updateMessageMutation.reset();
        setEditingMessage(message);
      },
      onOpenTrace: (message: ChatMessage) => {
        if (!isMessageTraceUiEnabled()) {
          return;
        }

        setTraceMessage(message);
      },
      onRegenerateAssistant: (message: ChatMessage) => {
        regenerateMutation.reset();
        setRegeneratingMessage(message);
      },
      onRollbackToUser: (message: ChatMessage) => {
        setRollbackTarget(sessionId, { messageId: message.id, content: message.content });
        setDraft(sessionId, message.content);
      },
    }),
    [
      deleteAssistantMutation,
      regenerateMutation,
      sessionId,
      setDraft,
      setRollbackTarget,
      updateMessageMutation,
    ],
  );

  useEffect(() => {
    return window.infinity.chatRuntime.onStreamEvent((event: ChatStreamEvent) => {
      const current = queryClient.getQueryData<MessagePagesData>(queryKey);
      const currentMessages = flattenMessagePages(current);
      const result = mergeChatStreamEvent(currentMessages, event, { projectId, sessionId });

      if (result.messages !== currentMessages) {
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
      }

      if (result.startedStreamingMessageId) {
        markMessageStreaming(sessionId, result.startedStreamingMessageId);
      }

      if (result.completedStreamingMessageId) {
        clearMessageStreaming(sessionId, result.completedStreamingMessageId);
      }

      if (result.failedStreamingMessageId) {
        clearMessageStreaming(sessionId, result.failedStreamingMessageId);
      }

      if (
        event.type === 'failed' &&
        event.projectId === projectId &&
        event.sessionId === sessionId
      ) {
        invalidateContextState();
        setRuntimeError(toStableUserFacingError(event.error));
      }
    });
  }, [
    clearMessageStreaming,
    invalidateContextState,
    markMessageStreaming,
    projectId,
    queryClient,
    queryKey,
    sessionId,
  ]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase('ru-RU') === 'f') {
        event.preventDefault();
        openOverlay('search');
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openOverlay]);

  useEffect(() => {
    if (highlightedMessageId === null) {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => setHighlightedMessageId(null), 2200);

    return () => window.clearTimeout(timeoutId);
  }, [highlightedMessageId]);

  function handleSend(content: string): void {
    const trimmedContent = content.trim();

    if (!trimmedContent || sendMutation.isPending || rollbackMutation.isPending) {
      return;
    }

    setRuntimeError(null);
    if (rollbackTarget !== null) {
      void queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
        applyRollbackToMessagePages(current, {
          targetUserMessageId: rollbackTarget.messageId,
          content: trimmedContent,
        }),
      );
      rollbackMutation.mutate(trimmedContent);
      return;
    }

    clearDraft(sessionId);
    void queryClient.cancelQueries({ queryKey });
    sendMutation.mutate(trimmedContent);
  }

  function handleCancelRollback(): void {
    clearRollbackTarget(sessionId);
  }

  function handleOpenSessionPromptEditor(): void {
    updateSessionPromptMutation.reset();
    setIsSessionPromptEditorOpen(true);
  }

  function handleOpenSessionModelDialog(): void {
    updateSessionModelMutation.reset();
    setIsSessionModelDialogOpen(true);
  }

  function handleCloseSessionPromptEditor(): void {
    updateSessionPromptMutation.reset();
    setIsSessionPromptEditorOpen(false);
  }

  const { fetchNextPage } = messagesQuery;
  const handleLoadOlder = useCallback((): void => {
    void fetchNextPage();
  }, [fetchNextPage]);
  const handleJumpToMessage = useCallback(
    async (messageId: string): Promise<void> => {
      await queryClient.cancelQueries({ queryKey });
      const page = await window.infinity.messages.getAround({
        messageId,
        beforeLimit: 40,
        afterLimit: 20,
      });

      if (!messagePageMatchesScope(page, { messageId, projectId, sessionId })) {
        void queryClient.invalidateQueries({ queryKey });
        return;
      }

      queryClient.setQueryData<MessagePagesData>(queryKey, seedMessageWindow(page));
      setHighlightedMessageId(messageId);
      setJumpToMessageId(messageId);
      closeOverlay();
    },
    [closeOverlay, projectId, queryClient, queryKey, sessionId],
  );
  const handleSearchResultJump = useCallback(
    async (messageId: string, result: IpcResponse<'messages:search'>[number]): Promise<void> => {
      if (result.message.sessionId !== sessionId) {
        closeOverlay();
        await navigateToSessionMessage?.(messageId, result.message.sessionId);
        return;
      }

      await handleJumpToMessage(messageId);
    },
    [closeOverlay, handleJumpToMessage, navigateToSessionMessage, sessionId],
  );
  const handleProjectDeleted = useCallback((): void => {
    closeOverlay();
    void onProjectDeleted?.();
  }, [closeOverlay, onProjectDeleted]);

  useEffect(() => {
    if (routedHighlightedMessageId === null) {
      handledRoutedMessageIdRef.current = null;
      return;
    }

    if (handledRoutedMessageIdRef.current === routedHighlightedMessageId) {
      return;
    }

    handledRoutedMessageIdRef.current = routedHighlightedMessageId;
    void handleJumpToMessage(routedHighlightedMessageId);
  }, [handleJumpToMessage, routedHighlightedMessageId]);

  return (
    <section className={styles.screen} aria-labelledby="chat-screen-title">
      <h1 id="chat-screen-title" className={styles.screenTitle}>
        {t('routes.session.title')}
      </h1>
      <div className={styles.leftActions}>
        {onBackToProject ? (
          <IconButton
            className={styles.projectBackButton}
            label={t('routes.session.backToProject')}
            onClick={() => {
              void onBackToProject();
            }}
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
        ) : null}
        <IconButton
          className={styles.sessionPromptOpenButton}
          label={t('sessionSettings.open')}
          onClick={handleOpenSessionPromptEditor}
        >
          <FileText size={17} aria-hidden="true" />
        </IconButton>
        <button
          aria-label={t('chat.contextIndicatorLabel', { percent: contextPercent })}
          className={styles.contextIndicatorButton}
          onClick={() => setIsContextDialogOpen(true)}
          type="button"
        >
          <span
            className={styles.contextIndicatorFill}
            style={{ '--context-fill': `${contextPercent}%` } as CSSProperties}
          />
        </button>
      </div>
      <div className={styles.topActions}>
        <IconButton
          className={styles.memoryOpenButton}
          label={t('memory.open')}
          onClick={() => openOverlay('memory')}
        >
          <Brain size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.projectSettingsOpenButton}
          label={t('projectSettings.open')}
          onClick={() => openOverlay('projectSettings')}
        >
          <SlidersHorizontal size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.searchOpenButton}
          label={t('chat.searchOpen')}
          onClick={() => openOverlay('search')}
        >
          <Search size={17} aria-hidden="true" />
        </IconButton>
      </div>
      <ChatMessageList
        canLoadOlder={messagesQuery.hasNextPage}
        error={runtimeError ?? toQueryError(messagesQuery.error, t('chat.historyLoadError'))}
        highlightedMessageId={highlightedMessageId}
        isLoading={messagesQuery.isLoading}
        jumpToMessageId={jumpToMessageId}
        loadingOlder={messagesQuery.isFetchingNextPage}
        messageActions={messageActions}
        messages={messages}
        onJumpHandled={() => {
          setJumpToMessageId(null);
        }}
        onLoadOlder={handleLoadOlder}
        sessionId={sessionId}
      />
      <ChatComposer
        disabled={sendMutation.isPending || rollbackMutation.isPending}
        modelLabel={modelLabel}
        onCancelRollback={handleCancelRollback}
        onOpenFiles={() => openOverlay('files')}
        onOpenModelSelector={handleOpenSessionModelDialog}
        onSend={handleSend}
        rollbackTarget={rollbackTarget}
        sessionId={sessionId}
      />
      {activeOverlay === 'search' ? (
        <ChatSearchOverlay
          onClose={closeOverlay}
          onJumpToMessage={handleSearchResultJump}
          projectId={projectId}
          sessionId={sessionId}
        />
      ) : null}
      {activeOverlay === 'files' ? (
        <FileUploadOverlay onClose={closeOverlay} projectId={projectId} sessionId={sessionId} />
      ) : null}
      {activeOverlay === 'projectSettings' ? (
        <ProjectSettingsOverlay
          allowPromptTab={false}
          onClose={closeOverlay}
          onDeleted={handleProjectDeleted}
          projectId={projectId}
        />
      ) : null}
      {isSessionPromptEditorOpen ? (
        <SessionPromptEditorDialog
          initialDraft={
            sessionQuery.data === undefined
              ? null
              : sessionQuery.data === null
                ? ''
                : getSessionPromptFromSettings(sessionQuery.data.settings)
          }
          isError={sessionQuery.isError || updateSessionPromptMutation.isError}
          isLoading={sessionQuery.isLoading}
          onClose={handleCloseSessionPromptEditor}
          onSave={(draft) => updateSessionPromptMutation.mutate(draft)}
          isSaving={updateSessionPromptMutation.isPending}
        />
      ) : null}
      {isSessionModelDialogOpen ? (
        <SessionModelDialog
          currentModelId={currentModelId}
          isSaving={updateSessionModelMutation.isPending}
          models={providerModels}
          onClose={() => setIsSessionModelDialogOpen(false)}
          onSelect={(modelId) => updateSessionModelMutation.mutate(modelId)}
        />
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
      {editingMessage ? (
        <MessageEditorDialog
          initialContent={editingMessage.content}
          isSaving={updateMessageMutation.isPending}
          onClose={() => setEditingMessage(null)}
          onSave={(content) => updateMessageMutation.mutate({ id: editingMessage.id, content })}
          title={t('chat.editMessage')}
        />
      ) : null}
      {deletingAssistantMessage ? (
        <DeleteAssistantDialog
          errorMessage={
            deleteAssistantMutation.isError
              ? toUserFacingError(deleteAssistantMutation.error, t('chat.deleteAssistantError'))
                  .message
              : null
          }
          isDeleting={deleteAssistantMutation.isPending}
          onClose={() => {
            deleteAssistantMutation.reset();
            setDeletingAssistantMessage(null);
          }}
          onConfirm={() => deleteAssistantMutation.mutate(deletingAssistantMessage)}
        />
      ) : null}
      {regeneratingMessage ? (
        <RegenerateAssistantDialog
          isSaving={regenerateMutation.isPending}
          onClose={() => setRegeneratingMessage(null)}
          onSave={(instructions) =>
            regenerateMutation.mutate({
              assistantMessageId: regeneratingMessage.id,
              instructions,
            })
          }
        />
      ) : null}
    </section>
  );
}

function DeleteAssistantDialog({
  errorMessage,
  isDeleting,
  onClose,
  onConfirm,
}: {
  readonly errorMessage: string | null;
  readonly isDeleting: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.confirmationDialog} labelledBy="delete-assistant-title">
        <ModalHeader
          closeLabel={t('chat.deleteAssistantClose')}
          onClose={onClose}
          title={t('chat.deleteAssistantTitle')}
          titleId="delete-assistant-title"
        />
        <ModalBody className={styles.confirmationBody}>
          <p className={styles.confirmationText}>{t('chat.deleteAssistantDescription')}</p>
          {errorMessage ? (
            <StatusChip dotLabel={errorMessage} role="alert" tone="warning">
              {errorMessage}
            </StatusChip>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <FormActions>
            <Button disabled={isDeleting} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button className={styles.dangerButton} disabled={isDeleting} onClick={onConfirm}>
              {t('chat.deleteAssistantConfirm')}
            </Button>
          </FormActions>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function RegenerateAssistantDialog({
  isSaving,
  onClose,
  onSave,
}: {
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSave: (instructions: string) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [instructions, setInstructions] = useState('');

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.messageEditorDialog} labelledBy="regenerate-message-title">
        <ModalHeader
          closeLabel={t('chat.regenerateAssistantClose')}
          onClose={onClose}
          title={t('chat.regenerateAssistant')}
          titleId="regenerate-message-title"
        />
        <ModalBody className={styles.messageEditorBody}>
          <label className={styles.messageEditorField}>
            <span>{t('chat.regenerateInstructionsLabel')}</span>
            <textarea
              className={styles.messageEditorTextarea}
              onChange={(event) => setInstructions(event.target.value)}
              value={instructions}
            />
          </label>
          <p className={styles.messageEditorHelp}>{t('chat.regenerateInstructionsHelp')}</p>
        </ModalBody>
        <ModalFooter>
          <FormActions>
            <Button disabled={isSaving} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={isSaving}
              onClick={() => onSave(instructions.trim())}
              variant="primary"
            >
              {t('chat.regenerateAssistantSubmit')}
            </Button>
          </FormActions>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function SessionPromptEditorDialog({
  initialDraft,
  isError,
  isLoading,
  isSaving,
  onClose,
  onSave,
}: {
  readonly initialDraft: string | null;
  readonly isError: boolean;
  readonly isLoading: boolean;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSave: (draft: string) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.sessionPromptDialog} labelledBy="session-system-prompt-title">
        <ModalHeader
          closeLabel={t('sessionSettings.promptEditorClose')}
          onClose={onClose}
          title={t('sessionSettings.promptEditorTitle')}
          titleId="session-system-prompt-title"
        />
        {isLoading || initialDraft === null ? (
          <>
            <ModalBody className={styles.sessionPromptBody}>
              <p className={styles.sessionPromptStatus}>{t('sessionSettings.loading')}</p>
              {isError ? (
                <StatusChip dotLabel={t('sessionSettings.saveError')} role="alert" tone="warning">
                  {t('sessionSettings.saveError')}
                </StatusChip>
              ) : null}
            </ModalBody>
            <ModalFooter>
              <FormActions>
                <Button disabled={isSaving} onClick={onClose}>
                  {t('common.cancel')}
                </Button>
                <Button disabled variant="primary">
                  {t('sessionSettings.applyPrompt')}
                </Button>
              </FormActions>
            </ModalFooter>
          </>
        ) : (
          <SessionPromptEditorForm
            initialDraft={initialDraft}
            isError={isError}
            isSaving={isSaving}
            onClose={onClose}
            onSave={onSave}
          />
        )}
      </ModalDialog>
    </ModalBackdrop>
  );
}

function SessionPromptEditorForm({
  initialDraft,
  isError,
  isSaving,
  onClose,
  onSave,
}: {
  readonly initialDraft: string;
  readonly isError: boolean;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSave: (draft: string) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initialDraft);

  return (
    <>
      <ModalBody className={styles.sessionPromptBody}>
        <textarea
          aria-label={t('sessionSettings.promptEditorLabel')}
          className={styles.sessionPromptEditor}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          value={draft}
        />
        {isError ? (
          <StatusChip dotLabel={t('sessionSettings.saveError')} role="alert" tone="warning">
            {t('sessionSettings.saveError')}
          </StatusChip>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <FormActions>
          <Button disabled={isSaving} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={isSaving} onClick={() => onSave(draft)} variant="primary">
            {t('sessionSettings.applyPrompt')}
          </Button>
        </FormActions>
      </ModalFooter>
    </>
  );
}

function getSessionPromptFromSettings(
  settings: NonNullable<IpcResponse<'sessions:get'>>['settings'],
): string {
  if (!isJsonRecord(settings)) {
    return '';
  }

  const prompts = settings.prompts;

  if (!isJsonRecord(prompts) || typeof prompts.systemPrompt !== 'string') {
    return '';
  }

  return prompts.systemPrompt;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergeMessageIntoPage(page: MessagePage, streamingMessage: ChatMessage): MessagePage {
  const messages = mergeMessage(page.messages, streamingMessage);

  return {
    ...page,
    messages,
    pageInfo: {
      ...page.pageInfo,
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
    },
  };
}

function messagePageMatchesScope(
  page: MessagePage,
  {
    messageId,
    projectId,
    sessionId,
  }: {
    readonly messageId: string;
    readonly projectId: string;
    readonly sessionId: string;
  },
): boolean {
  return (
    page.messages.some((message) => message.id === messageId) &&
    page.messages.every(
      (message) => message.projectId === projectId && message.sessionId === sessionId,
    )
  );
}

function toQueryError(error: unknown, fallback: string): UserFacingError | null {
  if (!error) {
    return null;
  }

  return toUserFacingError(error, fallback);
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

function toStableUserFacingError(
  error: Extract<ChatStreamEvent, { type: 'failed' }>['error'],
): UserFacingError {
  if (error.fieldErrors === undefined) {
    return {
      code: error.code,
      message: error.message,
    };
  }

  return {
    code: error.code,
    message: error.message,
    fieldErrors: error.fieldErrors,
  };
}

function getActiveStreamingRows({
  current,
  excludedMessageIds,
  projectId,
  sessionId,
}: {
  readonly current: readonly ChatMessage[];
  readonly excludedMessageIds: ReadonlySet<string>;
  readonly projectId: string;
  readonly sessionId: string;
}): ChatMessage[] {
  const streamingMessageIds =
    useChatUiStore.getState().streamingMessageIdsBySessionId[sessionId] ?? [];

  return current.filter(
    (message) =>
      message.projectId === projectId &&
      message.sessionId === sessionId &&
      message.status === 'streaming' &&
      !excludedMessageIds.has(message.id) &&
      streamingMessageIds.includes(message.id),
  );
}

function clearCanonicalStreamingMarkers({
  history,
  sessionId,
}: {
  readonly history: readonly ChatMessage[];
  readonly sessionId: string;
}): void {
  const { clearMessageStreaming } = useChatUiStore.getState();

  for (const message of history) {
    if (message.status !== 'streaming') {
      clearMessageStreaming(sessionId, message.id);
    }
  }
}
