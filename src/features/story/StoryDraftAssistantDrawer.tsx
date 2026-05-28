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
import { Button, ComposerBase, IconButton, SegmentedControl, StatusChip } from '@shared/ui';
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
  parseDraftPatchToolCall,
  type DraftAssistantMode,
  type DraftPatchToolCall,
} from './story-draft-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type DraftAssistantSession = IpcResponse<'sessions:list'>[number];
type DraftAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'loading' | 'loaded' | 'error';

type StoryDraftAssistantDrawerProps = {
  readonly draftMarkdown: string;
  readonly onClose: () => void;
  readonly onDraftProposal: (toolCall: DraftPatchToolCall) => void;
  readonly project: StoryProject;
  readonly projectId: string;
};

const DRAFT_ASSISTANT_TITLE = 'Ассистент черновика';
const DRAFT_ASSISTANT_KIND = 'draft-assistant';
const DRAFT_PROMPT_LIMIT = 24000;
const STORY_DRAFT_CHAT_KEY = 'story-draft';

export function StoryDraftAssistantDrawer({
  draftMarkdown,
  onClose,
  onDraftProposal,
  project,
  projectId,
}: StoryDraftAssistantDrawerProps): JSX.Element {
  const [assistantMode, setAssistantMode] = useState<DraftAssistantMode>('discuss');
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<DraftAssistantSession | null>(null);
  const [clearRequested, setClearRequested] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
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
  const requestPending = isSending || isRegenerating || isClearing;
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
      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: buildDraftAssistantPrompt(project, draftMarkdown, assistantMode),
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
      const toolCall = parseDraftPatchToolCall(result.assistantMessage.content);

      if (assistantMode === 'edit' && toolCall !== null) {
        onDraftProposal(toolCall);
      }

      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleRegenerateAssistantMessage(message: DraftAssistantMessage): Promise<void> {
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
            systemPrompt: buildDraftAssistantPrompt(project, draftMarkdown, assistantMode),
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

      const toolCall = parseDraftPatchToolCall(result.assistantMessage.content);

      if (assistantMode === 'edit' && toolCall !== null) {
        onDraftProposal(toolCall);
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
      <aside aria-label="AI ассистент" className={styles.drawer} role="complementary">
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

        <div className={styles.controls} aria-label="Режим AI ассистента">
          <SegmentedControl
            ariaLabel="Режим ассистента"
            className={styles.modeControl ?? ''}
            onSelect={(mode) => setAssistantMode(toDraftAssistantMode(mode))}
            selectedId={assistantMode}
            segments={[
              { id: 'discuss', label: 'Обсудить' },
              { id: 'edit', label: 'Править' },
            ]}
          />
        </div>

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

async function ensureDraftAssistantSession({
  draftMarkdown,
  project,
  sessions,
}: {
  readonly draftMarkdown: string;
  readonly project: StoryProject;
  readonly sessions: readonly DraftAssistantSession[];
}): Promise<DraftAssistantSession> {
  const existingSession = sessions.find((session) => isDraftAssistantSession(session));

  if (existingSession) {
    return existingSession;
  }

  return createDraftAssistantSession({ draftMarkdown, project });
}

function createDraftAssistantSession({
  draftMarkdown,
  project,
}: {
  readonly draftMarkdown: string;
  readonly project: StoryProject;
}): Promise<DraftAssistantSession> {
  return window.infinity.sessions.create({
    projectId: project.id,
    title: DRAFT_ASSISTANT_TITLE,
    settings: {
      createdBy: 'story-draft-screen',
      prompts: {
        systemPrompt: buildDraftAssistantPrompt(project, draftMarkdown, 'discuss'),
      },
      settingsVersion: 1,
      storyDraftAssistant: {
        kind: DRAFT_ASSISTANT_KIND,
        version: 1,
      },
    },
  });
}

function isDraftAssistantSession(session: DraftAssistantSession): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = settings.storyDraftAssistant;

  return isRecord(marker) && marker.kind === DRAFT_ASSISTANT_KIND;
}

function buildDraftAssistantPrompt(
  project: StoryProject,
  draftMarkdown: string,
  assistantMode: DraftAssistantMode,
): string {
  return [
    'Ты AI ассистент черновика интерактивной истории.',
    'Работай с Markdown-канвасом пользователя: помогай развивать завязку, структуру, тон, персонажей и вопросы для следующей конфигурации истории.',
    'У тебя два режима работы: ОБСУЖДЕНИЕ и ПРАВКА.',
    'Режим ОБСУЖДЕНИЕ: отвечай обычным текстом, задавай вопросы, анализируй варианты. Не вызывай draft.propose_patch и не возвращай JSON tool-call.',
    'Режим ПРАВКА: если пользователь просит изменить Markdown-канвас, производи правку только через tool draft.propose_patch.',
    'Tool draft.propose_patch принимает JSON: {"tool":"draft.propose_patch","arguments":{"summary":"короткое описание","revisedMarkdown":"полный обновленный Markdown черновика"}}.',
    'В режиме ПРАВКА возвращай только этот JSON tool-call без Markdown-заборов и без поясняющего текста, когда правка действительно нужна.',
    'Если данных недостаточно или пользователь просит обсудить идею, ответь обычным текстом и не вызывай draft.propose_patch даже в режиме ПРАВКА.',
    'Не вызывай draft.propose_patch по умолчанию. Этот tool нужен только для конкретного изменения Markdown-канваса.',
    `Активный режим: ${assistantMode === 'edit' ? 'ПРАВКА' : 'ОБСУЖДЕНИЕ'}.`,
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

function truncateDraftForPrompt(draftMarkdown: string): string {
  if (draftMarkdown.length <= DRAFT_PROMPT_LIMIT) {
    return draftMarkdown.length === 0 ? '[черновик пуст]' : draftMarkdown;
  }

  return `${draftMarkdown.slice(0, DRAFT_PROMPT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}

function getMessageRoleLabel(role: DraftAssistantMessage['role']): string {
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

function renderAssistantMessageContent(message: DraftAssistantMessage): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseDraftPatchToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены правки в канвасе.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}

function getLatestCompleteAssistantMessage(
  messages: readonly DraftAssistantMessage[],
): DraftAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

function replaceRegeneratedAssistantMessage(
  current: readonly DraftAssistantMessage[],
  userMessage: DraftAssistantMessage,
  assistantMessage: DraftAssistantMessage,
): readonly DraftAssistantMessage[] {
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

function toDraftAssistantMode(mode: string): DraftAssistantMode {
  return mode === 'edit' ? 'edit' : 'discuss';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
