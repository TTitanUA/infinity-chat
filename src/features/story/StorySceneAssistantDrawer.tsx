import {
  useCallback,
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
import type {
  AssistantModelExtraSettings,
  AssistantReasoningEffort,
  AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import { Button, ComposerBase, IconButton, StatusChip } from '@shared/ui';
import { StoryAssistantModelSettingsDialog } from './StoryAssistantModelSettingsDialog';
import styles from './StoryDraftAssistantDrawer.module.css';
import {
  buildStoryAssistantRuntimeSettings,
  createStoryAssistantPresetPatch,
  mergeStoryAssistantExtraSettings,
} from './story-assistant-model-settings';
import {
  parseSceneProfilePatchToolCall,
  SCENE_PROFILE_PATCH_TOOL_NAME,
  type SceneProfilePatchToolCall,
} from './story-scene-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type SceneAssistantSession = IpcResponse<'sessions:list'>[number];
type SceneAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'loading' | 'loaded' | 'error';

export type StorySceneAssistantProfile = {
  readonly availableCharacters?: readonly {
    readonly id: string;
    readonly label: string;
    readonly summary: string;
  }[];
  readonly availableLocations?: readonly {
    readonly id: string;
    readonly label: string;
    readonly summary: string;
  }[];
  readonly location: string;
  readonly npcAgentsText: string;
  readonly openingSituation: string;
  readonly participantsText: string;
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: string;
  readonly possibleDevelopmentsText: string;
  readonly projectTitle: string;
  readonly sceneId: string;
  readonly softLengthNote: string;
  readonly softLengthValue: string;
  readonly title: string;
};

type StorySceneAssistantDrawerProps = {
  readonly chatKey: string;
  readonly onClose: () => void;
  readonly onSceneProposal: (toolCall: SceneProfilePatchToolCall) => void;
  readonly profile: StorySceneAssistantProfile;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly sceneId: string;
};

const SCENE_ASSISTANT_KIND = 'story-scene-assistant';
const SCENE_ASSISTANT_PROMPT_LIMIT = 18000;

export function StorySceneAssistantDrawer({
  chatKey,
  onClose,
  onSceneProposal,
  profile,
  project,
  projectId,
  sceneId,
}: StorySceneAssistantDrawerProps): JSX.Element {
  const profileRef = useRef(profile);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<SceneAssistantSession | null>(null);
  const [clearRequested, setClearRequested] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [messages, setMessages] = useState<readonly SceneAssistantMessage[]>([]);
  const [models, setModels] = useState<readonly ProviderModel[]>([]);
  const [providers, setProviders] = useState<readonly Provider[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [settings, setSettingsState] = useState<ProjectAiChatSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<ProjectAiChatSettings | null>(null);
  const applySettings = useCallback((nextSettings: ProjectAiChatSettings): void => {
    settingsRef.current = nextSettings;
    setSettingsState(nextSettings);
  }, []);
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

  useEffect(() => {
    let cancelled = false;

    async function loadAssistant(): Promise<void> {
      setLoadStatus('loading');
      setRuntimeError(null);

      try {
        const [sessions, loadedSettings, loadedProviders] = await Promise.all([
          window.infinity.sessions.list({ projectId }),
          window.infinity.projectAiChats.getSettings({ chatKey, projectId }),
          window.infinity.providers.list(),
        ]);
        const sceneAssistant = await ensureSceneAssistantSession({
          profile: profileRef.current,
          project,
          sceneId,
          sessions,
        });
        const [messagePage, providerModels] = await Promise.all([
          window.infinity.messages.listPage({
            sessionId: sceneAssistant.id,
            limit: 50,
          }),
          loadedSettings.providerId === null
            ? Promise.resolve<readonly ProviderModel[]>([])
            : loadChatModels(loadedSettings.providerId),
        ]);

        if (cancelled) {
          return;
        }

        setAssistantSession(sceneAssistant);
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
  }, [applySettings, chatKey, project, projectId, sceneId]);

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

    const nextSettings = { ...currentSettings, ...patch };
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
      const currentModelId = settingsRef.current?.chatModelId ?? null;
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
            systemPrompt: buildSceneAssistantPrompt(project, profileRef.current),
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
      applySceneToolCall(result.assistantMessage.content);
      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleRegenerateAssistantMessage(message: SceneAssistantMessage): Promise<void> {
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
            systemPrompt: buildSceneAssistantPrompt(project, profileRef.current),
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
      applySceneToolCall(result.assistantMessage.content);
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
      const nextSession = await createSceneAssistantSession({
        profile: profileRef.current,
        project,
        sceneId,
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

  function applySceneToolCall(content: string): void {
    const toolCall = parseSceneProfilePatchToolCall(content);

    if (toolCall !== null) {
      onSceneProposal(toolCall);
    }
  }

  return (
    <>
      <aside
        aria-label="AI ассистент сцены"
        className={`${styles.drawer} ${styles.drawerCompact}`}
        role="complementary"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <span className={styles.kicker}>
              <Bot size={15} aria-hidden="true" />
              Story scene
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
                title="Настройки модели ассистента"
                type="button"
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                {modelLabel}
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

async function ensureSceneAssistantSession({
  profile,
  project,
  sceneId,
  sessions,
}: {
  readonly profile: StorySceneAssistantProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
  readonly sessions: readonly SceneAssistantSession[];
}): Promise<SceneAssistantSession> {
  const existingSession = sessions.find((session) => isSceneAssistantSession(session, sceneId));

  if (existingSession !== undefined) {
    return existingSession;
  }

  return createSceneAssistantSession({ profile, project, sceneId });
}

async function createSceneAssistantSession({
  profile,
  project,
  sceneId,
}: {
  readonly profile: StorySceneAssistantProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
}): Promise<SceneAssistantSession> {
  return window.infinity.sessions.create({
    projectId: project.id,
    title: `AI сцены: ${profile.title || 'Сцена'}`,
    settings: {
      createdBy: 'story-scene-screen',
      prompts: {
        systemPrompt: buildSceneAssistantPrompt(project, profile),
      },
      storySceneAssistant: {
        kind: SCENE_ASSISTANT_KIND,
        sceneId,
        version: 1,
      },
    },
  });
}

function isSceneAssistantSession(session: SceneAssistantSession, sceneId: string): boolean {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.storySceneAssistant)) {
    return false;
  }

  return settings.storySceneAssistant.kind === SCENE_ASSISTANT_KIND &&
    settings.storySceneAssistant.sceneId === sceneId;
}

function buildSceneAssistantPrompt(project: StoryProject, profile: StorySceneAssistantProfile): string {
  return [
    'Ты AI ассистент редактора сцены интерактивной истории.',
    'Работай в одном чате: можешь обсуждать сцену обычным текстом или предлагать структурные правки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты или данных недостаточно для изменения сцены - отвечай обычным текстом и не вызывай ${SCENE_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля сцены - предлагай правку только через tool ${SCENE_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${SCENE_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей сцены.`,
    `Tool ${SCENE_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createSceneToolExample()}.`,
    'Не используй вложенные arguments, patch, sceneSetup или fields. Неизмененные поля просто не включай в JSON.',
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Сцена - это подготовка будущего игрового эпизода: место, участники, стартовая ситуация, возможные ходы, мягкая длина и роль игрока.',
    'Роль игрока настраивается на уровне сцены и может меняться по ходу игры. Не делай ее глобальной настройкой проекта.',
    'playerRoleMode: character - игрок управляет персонажем; observer - наблюдатель/влияние без тела; director - режиссерская роль; custom - особое правило.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая сцена:',
    truncateForPrompt(JSON.stringify(profile, null, 2)),
  ].join('\n\n');
}

function createSceneToolExample(): string {
  return JSON.stringify({
    tool: SCENE_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    title: '...',
    location: '...',
    participantsText: 'id-1\\nid-2',
    npcAgentsText: 'id-2',
    openingSituation: '...',
    possibleDevelopmentsText: 'вариант 1\\nвариант 2',
    softLengthValue: '8',
    softLengthNote: 'примерно 8 ходов',
    playerRoleMode: 'character|observer|director|custom',
    playerRoleEntityId: 'character-id-or-null',
    playerRoleLabel: '...',
    playerRoleInstructions: '...',
  });
}

function truncateForPrompt(profileJson: string): string {
  if (profileJson.length <= SCENE_ASSISTANT_PROMPT_LIMIT) {
    return profileJson;
  }

  return `${profileJson.slice(0, SCENE_ASSISTANT_PROMPT_LIMIT)}\n\n[сцена обрезана для системного промпта]`;
}

function getMessageRoleLabel(role: SceneAssistantMessage['role']): string {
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

function renderAssistantMessageContent(message: SceneAssistantMessage): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseSceneProfilePatchToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены правки в сцене.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}

function getLatestCompleteAssistantMessage(
  messages: readonly SceneAssistantMessage[],
): SceneAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

function replaceRegeneratedAssistantMessage(
  current: readonly SceneAssistantMessage[],
  userMessage: SceneAssistantMessage,
  assistantMessage: SceneAssistantMessage,
): readonly SceneAssistantMessage[] {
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
