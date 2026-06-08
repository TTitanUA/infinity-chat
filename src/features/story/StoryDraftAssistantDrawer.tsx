import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type JSX,
} from 'react';
import { Bot, Send, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import type {
  AssistantModelExtraSettings,
  AssistantReasoningEffort,
  AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import { StoryAssistantModelSettingsDialog } from './StoryAssistantModelSettingsDialog';
import {
  StoryDraftAssistantMessageList,
  type StoryDraftAssistantLoadStatus,
} from './story-draft-assistant-drawer-ui';
import styles from './StoryDraftAssistantDrawer.module.css';
import type { DraftQuickAction } from './story-draft-assistant-quick-actions-model';
import {
  createStoryAssistantPresetPatch,
  mergeStoryAssistantExtraSettings,
} from './story-assistant-model-settings';
import { parseDraftPatchToolCall, type DraftPatchToolCall } from './story-draft-assistant-tools';
import {
  STORY_DRAFT_CHAT_KEY,
  clamp,
  findPreviousUserMessage,
  getLatestCompleteAssistantMessage,
  replaceRegeneratedAssistantMessage,
  type DraftAssistantMessage,
  type DraftAssistantSession,
  type DraftQuickActionId,
  type ProjectAiChatSettings,
  type Provider,
  type ProviderModel,
  type StoryProject,
} from './story-draft-assistant-drawer-model';
import {
  createDraftAssistantSession,
  ensureDraftAssistantSession,
  loadChatModels,
  regenerateDraftDiscussionMessage,
  regenerateDraftPatchPipelineMessage,
  replaceAssistantMessageContent,
  resolveDraftAssistantRoute,
  sendDraftDiscussionMessage,
  sendDraftPatchPipelineMessage,
} from './story-draft-assistant-runtime';

type StoryDraftAssistantDrawerProps = {
  readonly draftMarkdown: string;
  readonly onClose: () => void;
  readonly onDraftProposal: (toolCall: DraftPatchToolCall) => void;
  readonly project: StoryProject;
  readonly projectId: string;
};

export function StoryDraftAssistantDrawer({
  draftMarkdown,
  onClose,
  onDraftProposal,
  project,
  projectId,
}: StoryDraftAssistantDrawerProps): JSX.Element {
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<DraftAssistantSession | null>(null);
  const [clearRequested, setClearRequested] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<StoryDraftAssistantLoadStatus>('loading');
  const [messages, setMessages] = useState<readonly DraftAssistantMessage[]>([]);
  const [models, setModels] = useState<readonly ProviderModel[]>([]);
  const [providers, setProviders] = useState<readonly Provider[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [settings, setSettingsState] = useState<ProjectAiChatSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<ProjectAiChatSettings | null>(null);
  const sortedMessages = useMemo(() => sortMessagesForDisplay(messages), [messages]);
  const latestAssistantMessage = useMemo(
    () => getLatestCompleteAssistantMessage(sortedMessages),
    [sortedMessages],
  );
  const selectedProvider = providers.find((provider) => provider.id === settings?.providerId);
  const selectedModel = models.find((model) => model.id === settings?.chatModelId);
  const modelLabel = selectedModel?.displayName ?? selectedModel?.name ?? 'Модель';
  const [quickActionRunning, setQuickActionRunning] = useState<DraftQuickActionId | null>(null);
  const requestPending = isSending || isRegenerating || isClearing || quickActionRunning !== null;
  const canSend = assistantInput.trim().length > 0 && !requestPending && assistantSession !== null;

  function applySettings(nextSettings: ProjectAiChatSettings): void {
    settingsRef.current = nextSettings;
    setSettingsState(nextSettings);
  }

  useEffect(() => {
    let cancelled = false;

    async function loadAssistant(): Promise<void> {
      setLoadStatus('loading');
      setRuntimeError(null);

      try {
        const [sessions, loadedSettings, loadedProviders] = await Promise.all([
          window.infinity.sessions.list({ projectId }),
          window.infinity.projectAiChats.getSettings({
            projectId,
            chatKey: STORY_DRAFT_CHAT_KEY,
          }),
          window.infinity.providers.list(),
        ]);
        const draftAssistant = await ensureDraftAssistantSession({
          draftMarkdown,
          project,
          sessions,
        });
        const [messagePage, providerModels] = await Promise.all([
          window.infinity.messages.listPage({
            sessionId: draftAssistant.id,
            limit: 50,
          }),
          loadedSettings.providerId === null
            ? Promise.resolve<readonly ProviderModel[]>([])
            : loadChatModels(loadedSettings.providerId),
        ]);

        if (cancelled) {
          return;
        }

        setAssistantSession(draftAssistant);
        setMessages(messagePage.messages);
        setProviders(loadedProviders);
        setModels(providerModels);
        applySettings(loadedSettings);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadAssistant();

    return () => {
      cancelled = true;
    };
  }, [draftMarkdown, project, projectId]);

  useEffect(() => {
    if (assistantSession === null) {
      return undefined;
    }

    return window.infinity.chatRuntime.onStreamEvent((event) => {
      setMessages(
        (current) =>
          mergeChatStreamEvent(current, event, {
            projectId,
            sessionId: assistantSession.id,
          }).messages,
      );

      if (
        event.type === 'failed' &&
        event.projectId === projectId &&
        event.sessionId === assistantSession.id
      ) {
        setRuntimeError(event.error.message);
      }
    });
  }, [assistantSession, projectId]);

  async function persistSettingsPatch(
    patch: Partial<
      Pick<
        ProjectAiChatSettings,
        'chatModelId' | 'providerId' | 'settings' | 'temperature' | 'topP'
      >
    >,
  ): Promise<void> {
    const currentSettings = settingsRef.current;

    if (currentSettings === null) {
      return;
    }

    const nextSettings = {
      ...currentSettings,
      ...patch,
    };

    applySettings(nextSettings);
    setRuntimeError(null);

    try {
      applySettings(
        await window.infinity.projectAiChats.updateSettings({
          projectId,
          chatKey: STORY_DRAFT_CHAT_KEY,
          providerId: nextSettings.providerId,
          chatModelId: nextSettings.chatModelId,
          temperature: nextSettings.temperature,
          topP: nextSettings.topP,
          settings: nextSettings.settings,
        }),
      );
    } catch {
      applySettings(currentSettings);
      setRuntimeError('Не удалось сохранить настройки ассистента.');
    }
  }

  async function handleProviderChange(event: ChangeEvent<HTMLSelectElement>): Promise<void> {
    const providerId = event.currentTarget.value.length === 0 ? null : event.currentTarget.value;

    if (providerId === null) {
      setModels([]);
      await persistSettingsPatch({ providerId: null, chatModelId: null });
      return;
    }

    try {
      const providerModels = await loadChatModels(providerId);
      const currentSettings = settingsRef.current;
      const currentModelId = currentSettings?.chatModelId ?? null;
      const chatModelId =
        providerModels.find((model) => model.id === currentModelId)?.id ??
        providerModels[0]?.id ??
        null;

      setModels(providerModels);
      await persistSettingsPatch({ providerId, chatModelId });
    } catch {
      setRuntimeError('Не удалось загрузить модели провайдера.');
    }
  }

  function handleModelChange(event: ChangeEvent<HTMLSelectElement>): void {
    const chatModelId = event.currentTarget.value.length === 0 ? null : event.currentTarget.value;

    void persistSettingsPatch({ chatModelId });
  }

  function handlePresetSelect(presetId: Exclude<AssistantSamplingPresetId, 'custom'>): void {
    const currentSettings = settingsRef.current;

    if (currentSettings === null) {
      return;
    }

    void persistSettingsPatch(createStoryAssistantPresetPatch(currentSettings.settings, presetId));
  }

  function handleTemperatureValueChange(value: number): void {
    const currentSettings = settingsRef.current;

    if (!Number.isFinite(value) || currentSettings === null) {
      return;
    }

    void persistSettingsPatch({
      settings: mergeStoryAssistantExtraSettings(currentSettings.settings, {
        samplingPreset: 'custom',
      }),
      temperature: clamp(value, 0, 2),
    });
  }

  function handleTopPValueChange(value: number): void {
    const currentSettings = settingsRef.current;

    if (!Number.isFinite(value) || currentSettings === null) {
      return;
    }

    void persistSettingsPatch({
      settings: mergeStoryAssistantExtraSettings(currentSettings.settings, {
        samplingPreset: 'custom',
      }),
      topP: clamp(value, 0.01, 1),
    });
  }

  function handleExtraSettingsChange(patch: Partial<AssistantModelExtraSettings>): void {
    const currentSettings = settingsRef.current;

    if (currentSettings === null) {
      return;
    }

    void persistSettingsPatch({
      settings: mergeStoryAssistantExtraSettings(currentSettings.settings, {
        ...patch,
        samplingPreset: patch.samplingPreset ?? 'custom',
      }),
    });
  }

  function handleReasoningEffortChange(reasoningEffort: AssistantReasoningEffort): void {
    handleExtraSettingsChange({ reasoningEffort });
  }

  async function handleAssistantSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (assistantSession === null || requestPending) {
      return;
    }

    const content = assistantInput.trim();

    if (content.length === 0) {
      return;
    }

    setIsSending(true);
    setRuntimeError(null);

    try {
      const route = await resolveDraftAssistantRoute({
        content,
        draftMarkdown,
        project,
        settings: settingsRef.current,
      });
      const result =
        route.intent === 'patch'
          ? await sendDraftPatchPipelineMessage({
              assistantSession,
              content,
              draftMarkdown,
              project,
              projectId,
              routeInstruction: route.instruction,
              settings: settingsRef.current,
            })
          : await sendDraftDiscussionMessage({
              assistantSession,
              content,
              draftMarkdown,
              project,
              projectId,
              settings: settingsRef.current,
            });

      let assistantMessage = result.assistantMessage;
      const toolCall = parseDraftPatchToolCall(assistantMessage.content);

      if (toolCall !== null) {
        onDraftProposal(toolCall);
      } else if (route.intent === 'patch') {
        assistantMessage = await replaceAssistantMessageContent(
          assistantMessage,
          'Не удалось собрать правку в diff. Попробуйте уточнить запрос.',
        );
        setRuntimeError('Ассистент не смог собрать правку в diff. Попробуйте уточнить запрос.');
      }

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), assistantMessage),
      );
      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleQuickAction(action: DraftQuickAction): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setQuickActionRunning(action.id);
    setRuntimeError(null);

    try {
      const result =
        action.kind === 'patch'
          ? await sendDraftPatchPipelineMessage({
              assistantSession,
              content: action.content,
              draftMarkdown,
              project,
              projectId,
              routeInstruction: action.routeInstruction ?? action.content,
              settings: settingsRef.current,
            })
          : await sendDraftDiscussionMessage({
              assistantSession,
              content: action.content,
              draftMarkdown,
              project,
              projectId,
              settings: settingsRef.current,
            });

      let assistantMessage = result.assistantMessage;
      const toolCall = parseDraftPatchToolCall(assistantMessage.content);

      if (action.kind === 'patch') {
        if (toolCall !== null) {
          onDraftProposal(toolCall);
        } else {
          assistantMessage = await replaceAssistantMessageContent(
            assistantMessage,
            'Не удалось собрать правку в diff. Попробуйте уточнить запрос.',
          );
          setRuntimeError('Ассистент не смог собрать правку в diff. Попробуйте уточнить запрос.');
        }
      }

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), assistantMessage),
      );
    } catch {
      setRuntimeError('Не удалось запустить быструю проверку.');
    } finally {
      setQuickActionRunning(null);
    }
  }

  async function handleRegenerateAssistantMessage(message: DraftAssistantMessage): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setIsRegenerating(true);
    setRuntimeError(null);

    try {
      const previousUserMessage = findPreviousUserMessage(sortedMessages, message);
      const currentToolCall = parseDraftPatchToolCall(message.content);
      const result =
        currentToolCall !== null && previousUserMessage !== null
          ? await regenerateDraftPatchPipelineMessage({
              assistantMessageId: message.id,
              assistantSession,
              content: previousUserMessage.content,
              draftMarkdown,
              project,
              projectId,
              routeInstruction: currentToolCall.summary,
              settings: settingsRef.current,
            })
          : await regenerateDraftDiscussionMessage({
              assistantMessageId: message.id,
              assistantSession,
              draftMarkdown,
              project,
              projectId,
              settings: settingsRef.current,
            });

      let assistantMessage = result.assistantMessage;
      const toolCall = parseDraftPatchToolCall(assistantMessage.content);

      if (toolCall !== null) {
        onDraftProposal(toolCall);
      } else if (currentToolCall !== null) {
        assistantMessage = await replaceAssistantMessageContent(
          assistantMessage,
          'Не удалось пересобрать правку в diff. Попробуйте уточнить запрос.',
        );
        setRuntimeError('Ассистент не смог пересобрать правку в diff.');
      }

      setMessages((current) =>
        replaceRegeneratedAssistantMessage(current, result.userMessage, assistantMessage),
      );
    } catch {
      setRuntimeError('Не удалось перегенерировать ответ ассистента.');
    } finally {
      setIsRegenerating(false);
    }
  }

  async function handleClearAssistantChat(): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setIsClearing(true);
    setRuntimeError(null);

    try {
      await window.infinity.sessions.delete({ id: assistantSession.id });
      const nextSession = await createDraftAssistantSession({
        draftMarkdown,
        project,
      });

      setAssistantSession(nextSession);
      setMessages([]);
      setClearRequested(false);
    } catch {
      setRuntimeError('Не удалось очистить чат ассистента.');
    } finally {
      setIsClearing(false);
    }
  }

  return (
    <>
      <aside
        aria-label="AI ассистент"
        className={`${styles.drawer} ${styles.drawerCompact}`}
        role="complementary"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <span className={styles.kicker}>
              <Bot size={15} aria-hidden="true" />
              Story draft
            </span>
            <h2>AI ассистент</h2>
          </div>
          <div className={styles.headerActions}>
            <IconButton
              disabled={loadStatus !== 'loaded' || assistantSession === null || requestPending}
              label="Очистить чат ассистента"
              onClick={() => setClearRequested(true)}
            >
              <Trash2 size={17} aria-hidden="true" />
            </IconButton>
            <IconButton label="Закрыть AI ассистент" onClick={onClose}>
              <X size={17} aria-hidden="true" />
            </IconButton>
          </div>
        </header>

        <StoryDraftAssistantMessageList
          assistantSessionReady={assistantSession !== null}
          clearRequested={clearRequested}
          isRegenerating={isRegenerating}
          isSending={isSending}
          latestAssistantMessageId={latestAssistantMessage?.id ?? null}
          loadStatus={loadStatus}
          messages={sortedMessages}
          onClearCancel={() => setClearRequested(false)}
          onClearConfirm={() => void handleClearAssistantChat()}
          onQuickActionRun={(action) => void handleQuickAction(action)}
          onRegenerate={(message) => void handleRegenerateAssistantMessage(message)}
          quickActionRunning={quickActionRunning}
          requestPending={requestPending}
        />

        <form className={styles.composerForm} onSubmit={handleAssistantSubmit}>
          {runtimeError ? (
            <StatusChip dotLabel={runtimeError} role="alert" tone="warning">
              {runtimeError}
            </StatusChip>
          ) : null}
          <ComposerBase
            aria-label="Сообщение ассистенту"
            className={styles.composerInput}
            disabled={loadStatus !== 'loaded' || requestPending}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
              setAssistantInput(event.target.value)
            }
            placeholder="Сообщение ассистенту"
            surfaceClassName={styles.composerSurface}
            trailingActionsClassName={styles.composerTrailingActions}
            value={assistantInput}
            leadingActions={
              <button
                aria-expanded={settingsOpen}
                aria-label={`Текущая модель: ${
                  selectedProvider ? `${selectedProvider.name} / ${modelLabel}` : modelLabel
                }`}
                className={`${styles.modelPill} ${styles.modelPillInteractive}`}
                disabled={loadStatus !== 'loaded'}
                onClick={() => setSettingsOpen(true)}
                type="button"
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
                <span>{modelLabel}</span>
              </button>
            }
            trailingActions={
              <IconButton disabled={!canSend} label="Отправить" type="submit">
                <Send size={17} aria-hidden="true" />
              </IconButton>
            }
          />
        </form>
      </aside>
      {settingsOpen ? (
        <StoryAssistantModelSettingsDialog
          loadStatus={loadStatus}
          models={models}
          onClose={() => setSettingsOpen(false)}
          onExtraSettingsChange={handleExtraSettingsChange}
          onModelChange={handleModelChange}
          onPresetSelect={handlePresetSelect}
          onProviderChange={handleProviderChange}
          onReasoningEffortChange={handleReasoningEffortChange}
          onTemperatureChange={handleTemperatureValueChange}
          onTopPChange={handleTopPValueChange}
          providers={providers}
          settings={settings}
        />
      ) : null}
    </>
  );
}
