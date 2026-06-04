import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type JSX,
} from 'react';
import { Bot, LoaderCircle, Send, SlidersHorizontal, X } from 'lucide-react';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';
import type {
  AssistantModelExtraSettings,
  AssistantReasoningEffort,
  AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import type { IpcResponse } from '@shared/ipc';
import {
  isStoryParameterGenreNsfw,
  storyParameterAgencyModeSchema,
  storyParameterDetailLevelSchema,
  storyParameterGenreValues,
  storyParameterPaceValues,
  storyParameterPerspectiveSchema,
  storyParameterRatingSchema,
  storyParameterToneValues,
  type StoryParameters,
} from '@shared/story-settings';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import { StoryAssistantModelSettingsDialog } from './StoryAssistantModelSettingsDialog';
import {
  buildStoryAssistantRuntimeSettings,
  createStoryAssistantPresetPatch,
  mergeStoryAssistantExtraSettings,
} from './story-assistant-model-settings';
import {
  parseStoryParametersPatchToolCall,
  STORY_PARAMETERS_PATCH_TOOL_NAME,
  type StoryParametersPatchToolCall,
} from './story-parameters-assistant-tools';
import styles from './StoryDraftAssistantDrawer.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type ParametersAssistantSession = IpcResponse<'sessions:list'>[number];
type ParametersAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'error' | 'loaded' | 'loading';

type StoryParametersAssistantDrawerProps = {
  readonly draftMarkdown: string;
  readonly isNsfwProject: boolean;
  readonly onClose: () => void;
  readonly onParametersProposal: (toolCall: StoryParametersPatchToolCall) => void;
  readonly parameters: StoryParameters;
  readonly project: StoryProject;
  readonly projectId: string;
};

const STORY_PARAMETERS_ASSISTANT_TITLE = 'Ассистент параметров истории';
const STORY_PARAMETERS_ASSISTANT_KIND = 'story-parameters-assistant';
const STORY_PARAMETERS_CHAT_KEY = 'story-parameters';
const PARAMETERS_PROMPT_DRAFT_LIMIT = 24000;

export function StoryParametersAssistantDrawer({
  draftMarkdown,
  isNsfwProject,
  onClose,
  onParametersProposal,
  parameters,
  project,
  projectId,
}: StoryParametersAssistantDrawerProps): JSX.Element {
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<ParametersAssistantSession | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [messages, setMessages] = useState<readonly ParametersAssistantMessage[]>([]);
  const [models, setModels] = useState<readonly ProviderModel[]>([]);
  const [providers, setProviders] = useState<readonly Provider[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [settings, setSettingsState] = useState<ProjectAiChatSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<ProjectAiChatSettings | null>(null);
  const sortedMessages = useMemo(() => sortMessagesForDisplay(messages), [messages]);
  const selectedProvider = providers.find((provider) => provider.id === settings?.providerId);
  const selectedModel = models.find((model) => model.id === settings?.chatModelId);
  const modelLabel = selectedModel?.displayName ?? selectedModel?.name ?? 'Модель';
  const canSend = assistantInput.trim().length > 0 && !isSending && assistantSession !== null;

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
            chatKey: STORY_PARAMETERS_CHAT_KEY,
          }),
          window.infinity.providers.list(),
        ]);
        const parametersAssistant = await ensureParametersAssistantSession({
          draftMarkdown,
          isNsfwProject,
          parameters,
          project,
          sessions,
        });
        const [messagePage, providerModels] = await Promise.all([
          window.infinity.messages.listPage({
            sessionId: parametersAssistant.id,
            limit: 50,
          }),
          loadedSettings.providerId === null
            ? Promise.resolve<readonly ProviderModel[]>([])
            : loadChatModels(loadedSettings.providerId),
        ]);

        if (cancelled) {
          return;
        }

        setAssistantSession(parametersAssistant);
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
  }, [draftMarkdown, isNsfwProject, parameters, project, projectId]);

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
          chatKey: STORY_PARAMETERS_CHAT_KEY,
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

    if (assistantSession === null || isSending) {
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
            systemPrompt: buildParametersAssistantPrompt({
              draftMarkdown,
              isNsfwProject,
              parameters,
              project,
            }),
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
      const toolCall = parseStoryParametersPatchToolCall(result.assistantMessage.content);

      if (toolCall !== null) {
        onParametersProposal(toolCall);
      }

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
      );
      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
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
              Story parameters
            </span>
            <h2>AI ассистент</h2>
          </div>
          <div className={styles.headerActions}>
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
          {loadStatus === 'loaded' && sortedMessages.length === 0 && !isSending ? (
            <p className={styles.emptyAssistant}>История диалога пуста.</p>
          ) : null}
          {sortedMessages.map((message) => (
            <article className={styles.chatMessage} data-role={message.role} key={message.id}>
              <strong>{getMessageRoleLabel(message.role)}</strong>
              {renderAssistantMessageContent(message)}
            </article>
          ))}
          {isSending ? (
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
            disabled={loadStatus !== 'loaded' || isSending}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
              setAssistantInput(event.target.value)
            }
            placeholder="Вытащи параметры из черновика"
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

async function ensureParametersAssistantSession({
  draftMarkdown,
  isNsfwProject,
  parameters,
  project,
  sessions,
}: {
  readonly draftMarkdown: string;
  readonly isNsfwProject: boolean;
  readonly parameters: StoryParameters;
  readonly project: StoryProject;
  readonly sessions: readonly ParametersAssistantSession[];
}): Promise<ParametersAssistantSession> {
  const existingSession = sessions.find((session) => isParametersAssistantSession(session));

  if (existingSession) {
    return existingSession;
  }

  return window.infinity.sessions.create({
    projectId: project.id,
    title: STORY_PARAMETERS_ASSISTANT_TITLE,
    settings: {
      createdBy: 'story-parameters-screen',
      prompts: {
        systemPrompt: buildParametersAssistantPrompt({
          draftMarkdown,
          isNsfwProject,
          parameters,
          project,
        }),
      },
      settingsVersion: 1,
      storyParametersAssistant: {
        kind: STORY_PARAMETERS_ASSISTANT_KIND,
        version: 1,
      },
    },
  });
}

function isParametersAssistantSession(session: ParametersAssistantSession): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = settings.storyParametersAssistant;

  return isRecord(marker) && marker.kind === STORY_PARAMETERS_ASSISTANT_KIND;
}

function buildParametersAssistantPrompt({
  draftMarkdown,
  isNsfwProject,
  parameters,
  project,
}: {
  readonly draftMarkdown: string;
  readonly isNsfwProject: boolean;
  readonly parameters: StoryParameters;
  readonly project: StoryProject;
}): string {
  const allowedGenres = storyParameterGenreValues.filter(
    (genre) => isNsfwProject || !isStoryParameterGenreNsfw(genre),
  );

  return [
    'Ты AI ассистент параметров интерактивной истории.',
    'Помогай извлекать из черновика жанры, тон, темп, камеру, свободу игрока, возрастную рамку и жанровую динамику.',
    `Когда пользователь просит вытащить, обновить или предложить параметры, верни только JSON для ${STORY_PARAMETERS_PATCH_TOOL_NAME}.`,
    'Не возвращай Markdown-забор, пояснения перед JSON или неподдерживаемые значения.',
    `Формат: {"tool":"${STORY_PARAMETERS_PATCH_TOOL_NAME}","summary":"коротко почему","patch":{"genres":["Драма"],"toneTags":["Тревожный"],"pace":"Медленный","perspective":"third-person-limited","detailLevel":"balanced","agencyMode":"hybrid","rating":"teen","genreDynamics":{"baseline":"...","latentLayer":"...","escalationTriggers":"...","deescalationTriggers":"...","upperBound":"...","narratorRule":"..."},"notes":"..."}}.`,
    `Допустимые genres: ${allowedGenres.join(', ')}.`,
    `Допустимые toneTags: ${storyParameterToneValues.join(', ')}.`,
    `Допустимые pace: ${storyParameterPaceValues.join(', ')}.`,
    `Допустимые perspective: ${storyParameterPerspectiveSchema.options.join(', ')}.`,
    `Допустимые detailLevel: ${storyParameterDetailLevelSchema.options.join(', ')}.`,
    `Допустимые agencyMode: ${storyParameterAgencyModeSchema.options.join(', ')}.`,
    `Допустимые rating: ${storyParameterRatingSchema.options.join(', ')}.`,
    'Если черновик не дает уверенности по полю, не включай это поле в patch.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущие параметры:',
    JSON.stringify(parameters, null, 2),
    'Черновик истории:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

function truncateDraftForPrompt(draftMarkdown: string): string {
  if (draftMarkdown.length <= PARAMETERS_PROMPT_DRAFT_LIMIT) {
    return draftMarkdown.length === 0 ? '[черновик пуст]' : draftMarkdown;
  }

  return `${draftMarkdown.slice(0, PARAMETERS_PROMPT_DRAFT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}

function renderAssistantMessageContent(message: ParametersAssistantMessage): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseStoryParametersPatchToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены параметры истории.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}

function getMessageRoleLabel(role: ParametersAssistantMessage['role']): string {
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
