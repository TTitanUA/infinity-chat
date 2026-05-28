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

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type CharacterAssistantSession = IpcResponse<'sessions:list'>[number];
type CharacterAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'loading' | 'loaded' | 'error';

export type StoryCharacterAssistantProfile = {
  readonly description: string;
  readonly fields: readonly StoryCharacterAssistantProfileField[];
  readonly id: string;
  readonly importance: string;
  readonly name: string;
  readonly profile: Readonly<Record<string, string>>;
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
  readonly characterId: string;
  readonly chatKey: string;
  readonly onClose: () => void;
  readonly onProfileProposal: (toolCall: CharacterProfilePatchToolCall) => void;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
  readonly projectId: string;
};

const CHARACTER_ASSISTANT_TITLE = 'Ассистент персонажа';
const CHARACTER_ASSISTANT_KIND = 'character-assistant';
const CHARACTER_PROFILE_PROMPT_LIMIT = 18000;

export function StoryCharacterAssistantDrawer({
  characterId,
  chatKey,
  onClose,
  onProfileProposal,
  profile,
  project,
  projectId,
}: StoryCharacterAssistantDrawerProps): JSX.Element {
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
  }, [characterId, chatKey, project, projectId]);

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
            systemPrompt: buildCharacterAssistantPrompt(project, profileRef.current),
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
      const toolCall = parseCharacterProfilePatchToolCall(result.assistantMessage.content);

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
            systemPrompt: buildCharacterAssistantPrompt(project, profileRef.current),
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

      const toolCall = parseCharacterProfilePatchToolCall(result.assistantMessage.content);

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
              Story character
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
              {renderAssistantMessageContent(message)}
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
  characterId,
  profile,
  project,
  sessions,
}: {
  readonly characterId: string;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
  readonly sessions: readonly CharacterAssistantSession[];
}): Promise<CharacterAssistantSession> {
  const existingSession = sessions.find((session) =>
    isCharacterAssistantSession(session, characterId),
  );

  if (existingSession) {
    return existingSession;
  }

  return createCharacterAssistantSession({ characterId, profile, project });
}

function createCharacterAssistantSession({
  characterId,
  profile,
  project,
}: {
  readonly characterId: string;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
}): Promise<CharacterAssistantSession> {
  return window.infinity.sessions.create({
    projectId: project.id,
    title: `${CHARACTER_ASSISTANT_TITLE}: ${profile.name || characterId}`,
    settings: {
      createdBy: 'story-character-screen',
      prompts: {
        systemPrompt: buildCharacterAssistantPrompt(project, profile),
      },
      settingsVersion: 1,
      storyCharacterAssistant: {
        characterId,
        kind: CHARACTER_ASSISTANT_KIND,
        version: 1,
      },
    },
  });
}

function isCharacterAssistantSession(
  session: CharacterAssistantSession,
  characterId: string,
): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = settings.storyCharacterAssistant;

  return (
    isRecord(marker) &&
    marker.kind === CHARACTER_ASSISTANT_KIND &&
    marker.characterId === characterId
  );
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

function flattenProfileForPrompt(profile: StoryCharacterAssistantProfile): Record<string, string> {
  return {
    id: profile.id,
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

function renderAssistantMessageContent(message: CharacterAssistantMessage): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseCharacterProfilePatchToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены правки в профиле персонажа.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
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
