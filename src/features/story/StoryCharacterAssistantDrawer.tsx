import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type JSX,
} from 'react';
import { Bot, LoaderCircle, RefreshCcw, Send, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';
import { Button, ComposerBase, IconButton, StatusChip } from '@shared/ui';
import type {
  AssistantModelExtraSettings,
  AssistantReasoningEffort,
  AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import { StoryAssistantModelSettingsDialog } from './StoryAssistantModelSettingsDialog';
import styles from './StoryDraftAssistantDrawer.module.css';
import {
  buildStoryAssistantRuntimeSettings,
  createStoryAssistantPresetPatch,
  mergeStoryAssistantExtraSettings,
} from './story-assistant-model-settings';
import {
  buildEntityAssistantPrompt,
  buildEntityAssistantSessionCreateInput,
  clamp,
  getAssistantCopy,
  getAssistantProfileLabel,
  getLatestCompleteAssistantMessage,
  getMessageRoleLabel,
  isCharacterAssistantSession,
  parseEntityProfilePatchToolCall,
  replaceRegeneratedAssistantMessage,
  type CharacterAssistantMessage,
  type CharacterAssistantSession,
  type EntityAssistantKind,
  type EntityProfilePatchToolCall,
  type LoadStatus,
  type ProjectAiChatSettings,
  type Provider,
  type ProviderModel,
  type StoryCharacterAssistantProfile,
  type StoryProject,
} from './story-character-assistant-drawer-model';

type StoryCharacterAssistantDrawerProps = {
  readonly assistantKind?: EntityAssistantKind;
  readonly characterId: string;
  readonly chatKey: string;
  readonly onClose: () => void;
  readonly onProfileProposal: (toolCall: EntityProfilePatchToolCall) => void;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
  readonly projectId: string;
};

export function StoryCharacterAssistantDrawer({
  assistantKind = 'character',
  characterId,
  chatKey,
  onClose,
  onProfileProposal,
  profile,
  project,
  projectId,
}: StoryCharacterAssistantDrawerProps): JSX.Element {
  const assistantCopy = getAssistantCopy(assistantKind);
  const profileRef = useRef(profile);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<CharacterAssistantSession | null>(null);
  const [clearRequested, setClearRequested] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [messages, setMessages] = useState<readonly CharacterAssistantMessage[]>([]);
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
  const requestPending = isSending || isRegenerating || isClearing;
  const canSend = assistantInput.trim().length > 0 && !requestPending && assistantSession !== null;

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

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
            chatKey,
          }),
          window.infinity.providers.list(),
        ]);
        const characterAssistant = await ensureCharacterAssistantSession({
          assistantKind,
          characterId,
          profile: profileRef.current,
          project,
          sessions,
        });
        const [messagePage, providerModels] = await Promise.all([
          window.infinity.messages.listPage({
            sessionId: characterAssistant.id,
            limit: 50,
          }),
          loadedSettings.providerId === null
            ? Promise.resolve<readonly ProviderModel[]>([])
            : loadChatModels(loadedSettings.providerId),
        ]);

        if (cancelled) {
          return;
        }

        setAssistantSession(characterAssistant);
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
  }, [assistantKind, characterId, chatKey, project, projectId]);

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
          chatKey,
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
      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: buildEntityAssistantPrompt(assistantKind, project, profileRef.current),
          },
        },
      });

      const runtimeSettings = buildStoryAssistantRuntimeSettings(settingsRef.current);
      const result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId: assistantSession.id,
        content,
        ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
      });

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
      );
      const toolCall = parseEntityProfilePatchToolCall(
        assistantKind,
        result.assistantMessage.content,
      );

      if (toolCall !== null) {
        onProfileProposal(toolCall);
      }

      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleRegenerateAssistantMessage(
    message: CharacterAssistantMessage,
  ): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setIsRegenerating(true);
    setRuntimeError(null);

    try {
      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: buildEntityAssistantPrompt(assistantKind, project, profileRef.current),
          },
        },
      });

      const runtimeSettings = buildStoryAssistantRuntimeSettings(settingsRef.current);
      const result = await window.infinity.chatRuntime.regenerateAssistantMessage({
        projectId,
        sessionId: assistantSession.id,
        assistantMessageId: message.id,
        instructions: '',
        ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
      });

      setMessages((current) =>
        replaceRegeneratedAssistantMessage(current, result.userMessage, result.assistantMessage),
      );

      const toolCall = parseEntityProfilePatchToolCall(
        assistantKind,
        result.assistantMessage.content,
      );

      if (toolCall !== null) {
        onProfileProposal(toolCall);
      }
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
      const nextSession = await createCharacterAssistantSession({
        assistantKind,
        characterId,
        profile: profileRef.current,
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
              {assistantCopy.kicker}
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

        <div className={styles.messageList} aria-live="polite">
          {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
          {loadStatus === 'error' ? (
            <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
          ) : null}
          {loadStatus === 'loaded' &&
          sortedMessages.length === 0 &&
          !isSending &&
          !isRegenerating ? (
            <p className={styles.emptyAssistant}>История диалога пуста.</p>
          ) : null}
          {clearRequested ? (
            <article className={styles.clearConfirm}>
              <p>Очистить историю ассистента?</p>
              <div className={styles.clearActions}>
                <Button
                  disabled={requestPending}
                  onClick={() => setClearRequested(false)}
                  type="button"
                  variant="ghost"
                >
                  Отмена
                </Button>
                <Button
                  disabled={requestPending}
                  onClick={() => void handleClearAssistantChat()}
                  type="button"
                  variant="secondary"
                >
                  Очистить
                </Button>
              </div>
            </article>
          ) : null}
          {sortedMessages.map((message) => (
            <article className={styles.chatMessage} data-role={message.role} key={message.id}>
              <strong>{getMessageRoleLabel(message.role)}</strong>
              {renderAssistantMessageContent(message, assistantKind)}
              {message.role === 'assistant' && latestAssistantMessage?.id === message.id ? (
                <div className={styles.messageActions}>
                  <IconButton
                    disabled={requestPending}
                    label="Перегенерировать ответ"
                    onClick={() => void handleRegenerateAssistantMessage(message)}
                  >
                    <RefreshCcw size={15} aria-hidden="true" />
                  </IconButton>
                </div>
              ) : null}
            </article>
          ))}
          {isSending || isRegenerating ? (
            <article className={styles.pendingMessage} role="status">
              <LoaderCircle size={16} aria-hidden="true" />
              <span>Ассистент думает...</span>
            </article>
          ) : null}
        </div>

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

async function ensureCharacterAssistantSession({
  assistantKind,
  characterId,
  profile,
  project,
  sessions,
}: {
  readonly assistantKind: EntityAssistantKind;
  readonly characterId: string;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
  readonly sessions: readonly CharacterAssistantSession[];
}): Promise<CharacterAssistantSession> {
  const existingSession = sessions.find((session) =>
    isCharacterAssistantSession(session, assistantKind, characterId),
  );

  if (existingSession) {
    return existingSession;
  }

  return createCharacterAssistantSession({ assistantKind, characterId, profile, project });
}

function createCharacterAssistantSession({
  assistantKind,
  characterId,
  profile,
  project,
}: {
  readonly assistantKind: EntityAssistantKind;
  readonly characterId: string;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
}): Promise<CharacterAssistantSession> {
  return window.infinity.sessions.create(
    buildEntityAssistantSessionCreateInput({
      assistantKind,
      characterId,
      profile,
      project,
    }),
  );
}

function renderAssistantMessageContent(
  message: CharacterAssistantMessage,
  assistantKind: EntityAssistantKind,
): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseEntityProfilePatchToolCall(assistantKind, message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены правки в профиле {getAssistantProfileLabel(assistantKind)}.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}

async function loadChatModels(providerId: string): Promise<readonly ProviderModel[]> {
  const providerSelections = await window.infinity.models.getProviderSelections({ providerId });

  return providerSelections.selectedModels.filter((model) => model.modelType === 'chat');
}
