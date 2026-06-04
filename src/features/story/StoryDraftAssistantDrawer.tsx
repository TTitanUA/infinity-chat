import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type JSX,
} from 'react';
import {
  Bot,
  ClipboardCheck,
  LoaderCircle,
  RefreshCcw,
  ScanSearch,
  SearchCheck,
  Send,
  SlidersHorizontal,
  SpellCheck,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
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
  DRAFT_PATCH_TOOL_NAME,
  parseDraftAssistantRoute,
  parseDraftPatchToolCall,
  type DraftPatchToolCall,
} from './story-draft-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type DraftAssistantSession = IpcResponse<'sessions:list'>[number];
type DraftAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type RuntimeSettings = IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'loading' | 'loaded' | 'error';
type DraftQuickActionId = 'continuity' | 'extractability' | 'proofread' | 'stray-elements';

type DraftQuickAction = {
  readonly content: string;
  readonly icon: LucideIcon;
  readonly id: DraftQuickActionId;
  readonly kind: 'patch' | 'report';
  readonly label: string;
  readonly routeInstruction?: string;
};

type StoryDraftAssistantDrawerProps = {
  readonly draftMarkdown: string;
  readonly onClose: () => void;
  readonly onDraftProposal: (toolCall: DraftPatchToolCall) => void;
  readonly project: StoryProject;
  readonly projectId: string;
};

const DRAFT_ASSISTANT_TITLE = 'Ассистент черновика';
const DRAFT_ASSISTANT_KIND = 'draft-assistant';
const DRAFT_ASSISTANT_WORKER_KIND = 'draft-assistant-worker';
const DRAFT_PROMPT_LIMIT = 24000;
const DRAFT_CREATIVE_OUTPUT_LIMIT = 32000;
const DRAFT_ROUTER_MAX_TOKENS = 512;
const DRAFT_FORMATTER_MAX_TOKENS = 12000;
const STORY_DRAFT_CHAT_KEY = 'story-draft';
const draftQuickActions = [
  {
    id: 'proofread',
    kind: 'patch',
    label: 'Орфография',
    icon: SpellCheck,
    content:
      'Исправь орфографию, пунктуацию, явные опечатки и подозрительные искажения имен в черновике. Если персонаж, локация или термин внезапно выглядит как опечатка уже заданного имени, восстанови более вероятный исходный вариант. Не добавляй новые сюжетные события.',
    routeInstruction:
      'Сделать только корректуру текста: орфография, пунктуация, опечатки, подозрительные искажения имен и терминов. Не менять стиль и факты без явного основания.',
  },
  {
    id: 'continuity',
    kind: 'patch',
    label: 'Нестыковки',
    icon: ScanSearch,
    content:
      'Проверь черновик на внутренние нестыковки: имена, родство, возраст, роли, место действия, последовательность событий, противоречивые факты. Исправь только те места, где противоречие очевидно из самого черновика. Не придумывай новые объяснения.',
    routeInstruction:
      'Найти и исправить очевидные внутренние нестыковки без добавления нового сюжета: имена, роли, родство, места, порядок событий и факты.',
  },
  {
    id: 'stray-elements',
    kind: 'patch',
    label: 'Лишние элементы',
    icon: SearchCheck,
    content:
      'Найди и убери лишние элементы, которые могли появиться из-за ошибки AI: внезапные новые имена, предметы, места, сущности или термины без опоры в черновике. Если элемент похож на опечатку известной сущности, исправь его вместо удаления. Не обедняй важные детали.',
    routeInstruction:
      'Удалить или исправить только подозрительные лишние элементы без опоры в черновике: внезапные имена, места, предметы, термины и сущности.',
  },
  {
    id: 'extractability',
    kind: 'report',
    label: 'Извлекаемость',
    icon: ClipboardCheck,
    content:
      'Оцени, насколько черновик подходит под извлечение данных для интерактивной истории. Дай короткий отчет: общий уровень готовности, что уже хорошо извлекается, чего не хватает для персонажей, локаций, групп, канона, сюжетных линий и связей, какие 3-7 правок сильнее всего улучшат извлечение. Не переписывай черновик и не возвращай tool-call.',
  },
] satisfies readonly DraftQuickAction[];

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

      setMessages((current) => mergeMessage(mergeMessage(current, result.userMessage), assistantMessage));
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

      setMessages((current) => mergeMessage(mergeMessage(current, result.userMessage), assistantMessage));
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

        <div className={styles.messageList} aria-live="polite">
          <section aria-label="Быстрые проверки черновика" className={styles.quickActions}>
            <span>Быстрые проверки</span>
            <div className={styles.quickActionGrid}>
              {draftQuickActions.map((action) => {
                const ActionIcon = action.icon;

                return (
                  <Button
                    disabled={loadStatus !== 'loaded' || assistantSession === null || requestPending}
                    key={action.id}
                    onClick={() => void handleQuickAction(action)}
                    type="button"
                    variant="secondary"
                  >
                    <ActionIcon size={15} aria-hidden="true" />
                    {action.label}
                  </Button>
                );
              })}
            </div>
          </section>
          {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
          {loadStatus === 'error' ? (
            <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
          ) : null}
          {loadStatus === 'loaded' && sortedMessages.length === 0 && !requestPending ? (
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
          {isSending || isRegenerating || quickActionRunning !== null ? (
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
        systemPrompt: buildDraftDiscussionPrompt(project, draftMarkdown),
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

async function resolveDraftAssistantRoute({
  content,
  draftMarkdown,
  project,
  settings,
}: {
  readonly content: string;
  readonly draftMarkdown: string;
  readonly project: StoryProject;
  readonly settings: ProjectAiChatSettings | null;
}): Promise<{ readonly intent: 'discuss' | 'patch'; readonly instruction: string }> {
  const routeContent = await runDraftWorkerCompletion({
    content,
    project,
    runtimeSettings: buildPreciseDraftRuntimeSettings(settings, DRAFT_ROUTER_MAX_TOKENS),
    systemPrompt: buildDraftRouterPrompt(project, draftMarkdown),
    title: 'роутер',
  });
  const route = parseDraftAssistantRoute(routeContent);

  return route ?? { intent: 'discuss', instruction: '' };
}

async function sendDraftDiscussionMessage({
  assistantSession,
  content,
  draftMarkdown,
  project,
  projectId,
  settings,
}: {
  readonly assistantSession: DraftAssistantSession;
  readonly content: string;
  readonly draftMarkdown: string;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly settings: ProjectAiChatSettings | null;
}): Promise<IpcResponse<'chatRuntime:sendMessage'>> {
  await window.infinity.sessions.update({
    id: assistantSession.id,
    settings: {
      prompts: {
        systemPrompt: buildDraftDiscussionPrompt(project, draftMarkdown),
      },
    },
  });

  const runtimeSettings = buildStoryAssistantRuntimeSettings(settings);

  return window.infinity.chatRuntime.sendMessage({
    projectId,
    sessionId: assistantSession.id,
    content,
    ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
  });
}

async function sendDraftPatchPipelineMessage({
  assistantSession,
  content,
  draftMarkdown,
  project,
  projectId,
  routeInstruction,
  settings,
}: {
  readonly assistantSession: DraftAssistantSession;
  readonly content: string;
  readonly draftMarkdown: string;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly routeInstruction: string;
  readonly settings: ProjectAiChatSettings | null;
}): Promise<IpcResponse<'chatRuntime:sendMessage'>> {
  const creativeMarkdown = await runDraftWorkerCompletion({
    content: formatDraftCreativeUserMessage(content, routeInstruction),
    project,
    runtimeSettings: buildStoryAssistantRuntimeSettings(settings),
    systemPrompt: buildDraftCreativePatchPrompt(project, draftMarkdown),
    title: 'творческая правка',
  });

  await window.infinity.sessions.update({
    id: assistantSession.id,
    settings: {
      prompts: {
        systemPrompt: buildDraftFormatterPrompt(project, draftMarkdown, creativeMarkdown),
      },
    },
  });

  const runtimeSettings = buildPreciseDraftRuntimeSettings(settings, DRAFT_FORMATTER_MAX_TOKENS);

  return window.infinity.chatRuntime.sendMessage({
    projectId,
    sessionId: assistantSession.id,
    content,
    ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
  });
}

async function regenerateDraftDiscussionMessage({
  assistantMessageId,
  assistantSession,
  draftMarkdown,
  project,
  projectId,
  settings,
}: {
  readonly assistantMessageId: string;
  readonly assistantSession: DraftAssistantSession;
  readonly draftMarkdown: string;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly settings: ProjectAiChatSettings | null;
}): Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>> {
  await window.infinity.sessions.update({
    id: assistantSession.id,
    settings: {
      prompts: {
        systemPrompt: buildDraftDiscussionPrompt(project, draftMarkdown),
      },
    },
  });

  const runtimeSettings = buildStoryAssistantRuntimeSettings(settings);

  return window.infinity.chatRuntime.regenerateAssistantMessage({
    projectId,
    sessionId: assistantSession.id,
    assistantMessageId,
    instructions: '',
    ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
  });
}

async function regenerateDraftPatchPipelineMessage({
  assistantMessageId,
  assistantSession,
  content,
  draftMarkdown,
  project,
  projectId,
  routeInstruction,
  settings,
}: {
  readonly assistantMessageId: string;
  readonly assistantSession: DraftAssistantSession;
  readonly content: string;
  readonly draftMarkdown: string;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly routeInstruction: string;
  readonly settings: ProjectAiChatSettings | null;
}): Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>> {
  const creativeMarkdown = await runDraftWorkerCompletion({
    content: formatDraftCreativeUserMessage(content, routeInstruction),
    project,
    runtimeSettings: buildStoryAssistantRuntimeSettings(settings),
    systemPrompt: buildDraftCreativePatchPrompt(project, draftMarkdown),
    title: 'творческая правка',
  });

  await window.infinity.sessions.update({
    id: assistantSession.id,
    settings: {
      prompts: {
        systemPrompt: buildDraftFormatterPrompt(project, draftMarkdown, creativeMarkdown),
      },
    },
  });

  const runtimeSettings = buildPreciseDraftRuntimeSettings(settings, DRAFT_FORMATTER_MAX_TOKENS);

  return window.infinity.chatRuntime.regenerateAssistantMessage({
    projectId,
    sessionId: assistantSession.id,
    assistantMessageId,
    instructions: '',
    ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
  });
}

async function runDraftWorkerCompletion({
  content,
  project,
  runtimeSettings,
  systemPrompt,
  title,
}: {
  readonly content: string;
  readonly project: StoryProject;
  readonly runtimeSettings: RuntimeSettings | undefined;
  readonly systemPrompt: string;
  readonly title: string;
}): Promise<string> {
  const workerSession = await window.infinity.sessions.create({
    projectId: project.id,
    title: `Служебный ассистент черновика: ${title}`,
    settings: {
      createdBy: 'story-draft-worker',
      prompts: {
        systemPrompt,
      },
      settingsVersion: 1,
      storyDraftAssistantWorker: {
        kind: DRAFT_ASSISTANT_WORKER_KIND,
        title,
        version: 1,
      },
    },
  });

  try {
    const result = await window.infinity.chatRuntime.sendMessage({
      projectId: project.id,
      sessionId: workerSession.id,
      content,
      ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
    });

    return result.assistantMessage.content;
  } finally {
    try {
      await window.infinity.sessions.delete({ id: workerSession.id });
    } catch {
      // Best effort cleanup: a failed worker deletion must not block the user's draft edit.
    }
  }
}

function buildPreciseDraftRuntimeSettings(
  settings: ProjectAiChatSettings | null,
  maxTokens: number,
): RuntimeSettings | undefined {
  const runtimeSettings = buildStoryAssistantRuntimeSettings(settings);

  if (runtimeSettings === undefined) {
    return undefined;
  }

  return {
    ...runtimeSettings,
    frequencyPenalty: 0,
    maxTokens,
    presencePenalty: 0,
    repeatPenalty: runtimeSettings.repeatPenalty ?? 1.08,
    temperature: 0.1,
    topK: 40,
    topP: 0.85,
  };
}

function buildDraftRouterPrompt(project: StoryProject, draftMarkdown: string): string {
  return [
    'Ты служебный роутер AI ассистента черновика интерактивной истории.',
    'Твоя задача - определить, хочет пользователь обсудить черновик или изменить Markdown-канвас.',
    'Верни только JSON без Markdown-заборов и без пояснений.',
    'Формат: {"intent":"discuss|patch","instruction":"коротко что нужно сделать"}.',
    'intent="patch" только если пользователь явно просит внести, добавить, переписать, доработать, исправить, структурировать или обновить текст черновика.',
    'intent="discuss" если пользователь просит совет, анализ, вопросы, оценку, варианты, объяснение или данных недостаточно для уверенной правки.',
    'При сомнении выбирай discuss. Не придумывай правку сам.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

function buildDraftDiscussionPrompt(project: StoryProject, draftMarkdown: string): string {
  return [
    'Ты AI ассистент черновика интерактивной истории.',
    'Обсуждай Markdown-канвас пользователя: помогай развивать завязку, структуру, тон, персонажей и вопросы для следующей конфигурации истории.',
    `В этом проходе не вызывай ${DRAFT_PATCH_TOOL_NAME}, не возвращай JSON и не переписывай весь черновик как tool-call.`,
    'Если пользователь просит изменить канвас, кратко объясни, что подготовишь правку; сама правка будет обработана отдельным служебным pipeline.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

function buildDraftCreativePatchPrompt(project: StoryProject, draftMarkdown: string): string {
  return [
    'Ты творческий редактор Markdown-черновика интерактивной истории.',
    'Сделай качественную литературную правку по запросу пользователя.',
    'Верни только полный обновленный Markdown черновика. Не возвращай JSON, tool-call, пояснения, преамбулу или Markdown-забор.',
    'Сохраняй исходные факты, имена, возраст, ограничения пользователя и уже заданные сюжетные инструкции, если пользователь явно не просит их поменять.',
    'Не переименовывай персонажей, локации и важные сущности без прямой просьбы.',
    'Если пользователь просит доработать по указаниям в конце черновика, выполни эти указания и интегрируй их в чистый черновик.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

function buildDraftFormatterPrompt(
  project: StoryProject,
  draftMarkdown: string,
  creativeMarkdown: string,
): string {
  return [
    'Ты строгий форматтер tool-call для AI ассистента черновика.',
    `Верни только JSON для ${DRAFT_PATCH_TOOL_NAME}. Никакого текста до или после JSON.`,
    `Формат только плоский: {"tool":"${DRAFT_PATCH_TOOL_NAME}","summary":"короткое описание","revisedMarkdown":"полный обновленный Markdown черновика"}.`,
    'Не используй вложенные arguments, input, patch или markdown-блоки.',
    'revisedMarkdown должен быть полным обновленным Markdown черновика.',
    'Не добавляй новые творческие идеи на этом шаге. Бери обновленный Markdown из результата творческого редактора.',
    'Если результат творческого редактора содержит пояснение вокруг черновика, извлеки только сам Markdown черновика.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Исходный черновик:',
    truncateDraftForPrompt(draftMarkdown),
    'Результат творческого редактора:',
    truncateCreativeOutputForPrompt(creativeMarkdown),
  ].join('\n\n');
}

function formatDraftCreativeUserMessage(content: string, routeInstruction: string): string {
  return [
    `Запрос пользователя: ${content}`,
    routeInstruction.trim().length === 0
      ? null
      : `Служебная интерпретация запроса: ${routeInstruction}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function truncateDraftForPrompt(draftMarkdown: string): string {
  if (draftMarkdown.length <= DRAFT_PROMPT_LIMIT) {
    return draftMarkdown.length === 0 ? '[черновик пуст]' : draftMarkdown;
  }

  return `${draftMarkdown.slice(0, DRAFT_PROMPT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}

function truncateCreativeOutputForPrompt(content: string): string {
  if (content.length <= DRAFT_CREATIVE_OUTPUT_LIMIT) {
    return content.length === 0 ? '[творческий проход не вернул текст]' : content;
  }

  return `${content.slice(0, DRAFT_CREATIVE_OUTPUT_LIMIT)}\n\n[результат творческого прохода обрезан для системного промпта]`;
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

async function replaceAssistantMessageContent(
  message: DraftAssistantMessage,
  content: string,
): Promise<DraftAssistantMessage> {
  try {
    return await window.infinity.messages.update({
      content,
      id: message.id,
      sessionId: message.sessionId,
    });
  } catch {
    return {
      ...message,
      content,
    };
  }
}

function findPreviousUserMessage(
  messages: readonly DraftAssistantMessage[],
  assistantMessage: DraftAssistantMessage,
): DraftAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message === undefined || message.orderIndex >= assistantMessage.orderIndex) {
      continue;
    }

    if (message.role === 'user' && message.status === 'complete') {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
