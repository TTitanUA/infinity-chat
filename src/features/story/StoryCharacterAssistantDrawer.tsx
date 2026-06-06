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
import type { IpcResponse } from '@shared/ipc';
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
  CHARACTER_PROFILE_PATCH_TOOL_NAME,
  parseCharacterProfilePatchToolCall,
  type CharacterProfilePatchToolCall,
} from './story-character-assistant-tools';
import {
  LOCATION_PROFILE_PATCH_TOOL_NAME,
  parseLocationProfilePatchToolCall,
  type LocationProfilePatchToolCall,
} from './story-location-assistant-tools';
import {
  GROUP_PROFILE_PATCH_TOOL_NAME,
  parseGroupProfilePatchToolCall,
  type GroupProfilePatchToolCall,
} from './story-group-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type CharacterAssistantSession = IpcResponse<'sessions:list'>[number];
type CharacterAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'loading' | 'loaded' | 'error';
type EntityAssistantKind = 'character' | 'group' | 'location';
type EntityProfilePatchToolCall =
  | CharacterProfilePatchToolCall
  | GroupProfilePatchToolCall
  | LocationProfilePatchToolCall;

export type StoryCharacterAssistantProfile = {
  readonly description: string;
  readonly fields: readonly StoryCharacterAssistantProfileField[];
  readonly displayName: string;
  readonly id: string;
  readonly importance: string;
  readonly name: string;
  readonly profile: Readonly<Record<string, string>>;
  readonly refSlug: string;
  readonly status: string;
  readonly visibility: string;
};

export type StoryCharacterAssistantProfileField = {
  readonly aiEditable: boolean;
  readonly description: string;
  readonly includeInContext: boolean;
  readonly key: string;
  readonly promptHint: string;
};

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

const CHARACTER_ASSISTANT_TITLE = 'Ассистент персонажа';
const CHARACTER_ASSISTANT_KIND = 'character-assistant';
const GROUP_ASSISTANT_TITLE = 'Ассистент группы';
const GROUP_ASSISTANT_KIND = 'group-assistant';
const LOCATION_ASSISTANT_TITLE = 'Ассистент локации';
const LOCATION_ASSISTANT_KIND = 'location-assistant';
const CHARACTER_PROFILE_PROMPT_LIMIT = 18000;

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
  const copy = getAssistantCopy(assistantKind);

  return window.infinity.sessions.create({
    projectId: project.id,
    title: `${copy.title}: ${getAssistantSessionEntityLabel(profile)}`,
    settings: {
      createdBy: getAssistantCreatedBy(assistantKind),
      prompts: {
        systemPrompt: buildEntityAssistantPrompt(assistantKind, project, profile),
      },
      settingsVersion: 1,
      ...createAssistantSessionMarker(assistantKind, characterId),
    },
  });
}

function getAssistantSessionEntityLabel(profile: StoryCharacterAssistantProfile): string {
  const displayName = profile.displayName.trim();

  if (displayName.length > 0) {
    return displayName;
  }

  const refSlug = profile.refSlug.trim();

  if (refSlug.length > 0) {
    return refSlug;
  }

  const name = profile.name.trim();

  return name || 'Сущность';
}

function isCharacterAssistantSession(
  session: CharacterAssistantSession,
  assistantKind: EntityAssistantKind,
  characterId: string,
): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = getAssistantSessionMarker(settings, assistantKind);

  return (
    isRecord(marker) &&
    marker.kind === getAssistantSessionKind(assistantKind) &&
    getAssistantMarkerEntityId(marker, assistantKind) === characterId
  );
}

function createAssistantSessionMarker(
  assistantKind: EntityAssistantKind,
  entityId: string,
): Record<string, unknown> {
  if (assistantKind === 'group') {
    return {
      storyGroupAssistant: {
        groupId: entityId,
        kind: GROUP_ASSISTANT_KIND,
        version: 1,
      },
    };
  }

  if (assistantKind === 'location') {
    return {
      storyLocationAssistant: {
        kind: LOCATION_ASSISTANT_KIND,
        locationId: entityId,
        version: 1,
      },
    };
  }

  return {
    storyCharacterAssistant: {
      characterId: entityId,
      kind: CHARACTER_ASSISTANT_KIND,
      version: 1,
    },
  };
}

function getAssistantCreatedBy(assistantKind: EntityAssistantKind): string {
  if (assistantKind === 'group') {
    return 'story-group-screen';
  }

  if (assistantKind === 'location') {
    return 'story-location-screen';
  }

  return 'story-character-screen';
}

function getAssistantSessionMarker(
  settings: Record<string, unknown>,
  assistantKind: EntityAssistantKind,
): unknown {
  if (assistantKind === 'group') {
    return settings.storyGroupAssistant;
  }

  if (assistantKind === 'location') {
    return settings.storyLocationAssistant;
  }

  return settings.storyCharacterAssistant;
}

function getAssistantSessionKind(assistantKind: EntityAssistantKind): string {
  if (assistantKind === 'group') {
    return GROUP_ASSISTANT_KIND;
  }

  if (assistantKind === 'location') {
    return LOCATION_ASSISTANT_KIND;
  }

  return CHARACTER_ASSISTANT_KIND;
}

function getAssistantMarkerEntityId(
  marker: Record<string, unknown>,
  assistantKind: EntityAssistantKind,
): unknown {
  if (assistantKind === 'group') {
    return marker.groupId;
  }

  if (assistantKind === 'location') {
    return marker.locationId;
  }

  return marker.characterId;
}

function getAssistantCopy(assistantKind: EntityAssistantKind): {
  readonly kicker: string;
  readonly title: string;
} {
  if (assistantKind === 'group') {
    return { kicker: 'Story group', title: GROUP_ASSISTANT_TITLE };
  }

  if (assistantKind === 'location') {
    return { kicker: 'Story location', title: LOCATION_ASSISTANT_TITLE };
  }

  return { kicker: 'Story character', title: CHARACTER_ASSISTANT_TITLE };
}

function buildEntityAssistantPrompt(
  assistantKind: EntityAssistantKind,
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  if (assistantKind === 'group') {
    return buildGroupAssistantPrompt(project, profile);
  }

  if (assistantKind === 'location') {
    return buildLocationAssistantPrompt(project, profile);
  }

  return buildCharacterAssistantPrompt(project, profile);
}

function parseEntityProfilePatchToolCall(
  assistantKind: EntityAssistantKind,
  content: string,
): EntityProfilePatchToolCall | null {
  if (assistantKind === 'group') {
    return parseGroupProfilePatchToolCall(content);
  }

  if (assistantKind === 'location') {
    return parseLocationProfilePatchToolCall(content);
  }

  return parseCharacterProfilePatchToolCall(content);
}

function buildCharacterAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields.filter((field) => field.aiEditable);

  return [
    'Ты AI ассистент карточки персонажа интерактивной истории.',
    'Работай в одном чате: можешь обсуждать персонажа обычным текстом или предлагать структурные правки его карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${CHARACTER_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки персонажа - предлагай правку только через tool ${CHARACTER_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${CHARACTER_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${CHARACTER_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'appearance и clothing пиши как SD-friendly visual prompt: конкретные видимые признаки и предметы, не психологическая или литературная оценка.',
    'appearance: телосложение, рост, волосы (цвет/длина/форма), глаза (цвет/форма), кожа, лицо, шрамы, татуировки, осанка. Пример: "худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок".',
    'Не пиши в appearance абстрактные оценки, психологические состояния, сюжетные выводы и косвенные формулировки возраста. Возраст всегда пиши только в поле age.',
    'clothing: конкретная одежда, обувь, аксессуары, цвет, материал, степень износа. Пример: "выцветшая синяя футболка; джинсовые шорты; старые кеды; красная заколка". Не пиши общую оценку стиля без предметов.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая карточка персонажа:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
  ].join('\n\n');
}

function buildGroupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields.filter((field) => field.aiEditable);

  return [
    'Ты AI ассистент карточки группы интерактивной истории.',
    'Работай в одном чате: можешь обсуждать группу обычным текстом или предлагать структурные правки ее карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${GROUP_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки группы - предлагай правку только через tool ${GROUP_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${GROUP_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${GROUP_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createGroupToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'Группа не является одним человеком: описывай коллектив, состав, внутренние правила, напряжения и связи.',
    'members_summary держи компактным списком участников и ролей; dynamics описывает внутреннюю динамику; conflicts хранит напряжения и нерешенные проблемы.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая карточка группы:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
  ].join('\n\n');
}

function buildLocationAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields.filter((field) => field.aiEditable);

  return [
    'Ты AI ассистент карточки локации интерактивной истории.',
    'Работай в одном чате: можешь обсуждать локацию обычным текстом или предлагать структурные правки ее карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${LOCATION_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки локации - предлагай правку только через tool ${LOCATION_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${LOCATION_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${LOCATION_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createLocationToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'visual пиши как SD-friendly location visual prompt: конкретные видимые признаки места, не психологическая или литературная оценка.',
    'visual: материалы, форма, архитектура, природное окружение, освещение, погода, состояние, заметные объекты. Пример: "старый деревянный дом; широкая веранда; облупившаяся голубая краска; заросший яблоневый сад".',
    'Не пиши в visual абстрактные оценки, сюжетную функцию, атмосферу, секреты или выводы без видимого проявления. Атмосферу держи в atmosphere, функцию в function.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая карточка локации:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
  ].join('\n\n');
}

function flattenProfileForPrompt(profile: StoryCharacterAssistantProfile): Record<string, string> {
  return {
    displayName: profile.displayName,
    refSlug: profile.refSlug,
    name: profile.name,
    description: profile.description,
    status: profile.status,
    importance: profile.importance,
    visibility: profile.visibility,
    ...profile.profile,
  };
}

function createCharacterToolExample(
  editableFields: readonly StoryCharacterAssistantProfileField[],
): string {
  const editableFieldExample = Object.fromEntries(
    editableFields.map((field) => [field.key, '...']),
  );

  return JSON.stringify({
    tool: CHARACTER_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    name: '...',
    description: '...',
    status: 'draft|candidate|confirmed',
    importance: '0-5',
    visibility: 'assistant-visible|user-visible|private',
    ...editableFieldExample,
  });
}

function createGroupToolExample(
  editableFields: readonly StoryCharacterAssistantProfileField[],
): string {
  const editableFieldExample = Object.fromEntries(
    editableFields.map((field) => [field.key, '...']),
  );

  return JSON.stringify({
    tool: GROUP_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    name: '...',
    description: '...',
    status: 'draft|candidate|confirmed',
    visibility: 'assistant-visible|user-visible|private',
    ...editableFieldExample,
  });
}

function createLocationToolExample(
  editableFields: readonly StoryCharacterAssistantProfileField[],
): string {
  const editableFieldExample = Object.fromEntries(
    editableFields.map((field) => [field.key, '...']),
  );

  return JSON.stringify({
    tool: LOCATION_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    name: '...',
    description: '...',
    status: 'draft|candidate|confirmed',
    visibility: 'assistant-visible|user-visible|private',
    ...editableFieldExample,
  });
}

function formatProfileFieldHints(fields: readonly StoryCharacterAssistantProfileField[]): string {
  if (fields.length === 0) {
    return 'Активных полей нет.';
  }

  return fields
    .map((field) => {
      const rules = [field.description, field.promptHint].filter(Boolean).join(' ');
      const flags = [
        field.aiEditable ? 'tool:yes' : 'tool:no',
        field.includeInContext ? 'context:yes' : 'context:no',
      ].join(', ');

      return `- ${field.key} (${flags}): ${rules || 'без дополнительного правила'}`;
    })
    .join('\n');
}

function truncateProfileForPrompt(profileJson: string): string {
  if (profileJson.length <= CHARACTER_PROFILE_PROMPT_LIMIT) {
    return profileJson;
  }

  return `${profileJson.slice(0, CHARACTER_PROFILE_PROMPT_LIMIT)}\n\n[карточка обрезана для системного промпта]`;
}

function getMessageRoleLabel(role: CharacterAssistantMessage['role']): string {
  if (role === 'user') {
    return 'Вы';
  }

  if (role === 'assistant') {
    return 'Ассистент';
  }

  if (role === 'tool') {
    return 'Tool';
  }

  return 'System';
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

function getAssistantProfileLabel(assistantKind: EntityAssistantKind): string {
  if (assistantKind === 'group') {
    return 'группы';
  }

  if (assistantKind === 'location') {
    return 'локации';
  }

  return 'персонажа';
}

function getLatestCompleteAssistantMessage(
  messages: readonly CharacterAssistantMessage[],
): CharacterAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

function replaceRegeneratedAssistantMessage(
  current: readonly CharacterAssistantMessage[],
  userMessage: CharacterAssistantMessage,
  assistantMessage: CharacterAssistantMessage,
): readonly CharacterAssistantMessage[] {
  const retainedMessages = current.filter(
    (message) => message.orderIndex <= userMessage.orderIndex,
  );

  return mergeMessage(mergeMessage(retainedMessages, userMessage), assistantMessage);
}

async function loadChatModels(providerId: string): Promise<readonly ProviderModel[]> {
  const providerSelections = await window.infinity.models.getProviderSelections({ providerId });

  return providerSelections.selectedModels.filter((model) => model.modelType === 'chat');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
