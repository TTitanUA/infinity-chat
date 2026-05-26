import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type JSX,
} from 'react';
import { Bot, Send, SlidersHorizontal, X } from 'lucide-react';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import styles from './StoryDraftAssistantDrawer.module.css';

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
  project,
  projectId,
}: StoryDraftAssistantDrawerProps): JSX.Element {
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<DraftAssistantSession | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [messages, setMessages] = useState<readonly DraftAssistantMessage[]>([]);
  const [models, setModels] = useState<readonly ProviderModel[]>([]);
  const [providers, setProviders] = useState<readonly Provider[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [settings, setSettingsState] = useState<ProjectAiChatSettings | null>(null);
  const settingsRef = useRef<ProjectAiChatSettings | null>(null);
  const sortedMessages = useMemo(() => sortMessagesForDisplay(messages), [messages]);
  const selectedProvider = providers.find((provider) => provider.id === settings?.providerId);
  const selectedModel = models.find((model) => model.id === settings?.chatModelId);
  const modelLabel = selectedModel?.displayName ?? selectedModel?.name ?? 'Модель';
  const canSend = assistantInput.trim().length > 0 && !isSending && assistantSession !== null;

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

  function applySettings(nextSettings: ProjectAiChatSettings): void {
    settingsRef.current = nextSettings;
    setSettingsState(nextSettings);
  }

  async function persistSettingsPatch(
    patch: Partial<
      Pick<ProjectAiChatSettings, 'chatModelId' | 'providerId' | 'temperature' | 'topP'>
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

  function handleTemperatureChange(event: ChangeEvent<HTMLInputElement>): void {
    const temperature = Number.parseFloat(event.currentTarget.value);

    if (!Number.isFinite(temperature)) {
      return;
    }

    void persistSettingsPatch({ temperature: clamp(temperature, 0, 2) });
  }

  function handleTopPChange(event: ChangeEvent<HTMLInputElement>): void {
    const topP = Number.parseFloat(event.currentTarget.value);

    if (!Number.isFinite(topP)) {
      return;
    }

    void persistSettingsPatch({ topP: clamp(topP, 0.01, 1) });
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
            systemPrompt: buildDraftAssistantPrompt(project, draftMarkdown),
          },
        },
      });

      const runtimeSettings = buildRuntimeSettings(settingsRef.current);
      const result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId: assistantSession.id,
        content,
        ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
      });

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
    <aside aria-label="AI ассистент" className={styles.drawer} role="complementary">
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Bot size={15} aria-hidden="true" />
            Story draft
          </span>
          <h2>AI ассистент</h2>
        </div>
        <IconButton label="Закрыть AI ассистент" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>

      <div className={styles.controls} aria-label="Настройки AI ассистента">
        <label className={styles.field}>
          <span>Провайдер</span>
          <select
            aria-label="Провайдер"
            disabled={loadStatus !== 'loaded'}
            onChange={(event) => void handleProviderChange(event)}
            value={settings?.providerId ?? ''}
          >
            <option value="">Не выбран</option>
            {providers.map((provider) => (
              <option disabled={!provider.enabled} key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Модель</span>
          <select
            aria-label="Модель"
            disabled={loadStatus !== 'loaded' || settings?.providerId === null}
            onChange={handleModelChange}
            value={settings?.chatModelId ?? ''}
          >
            <option value="">Не выбрана</option>
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.displayName}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Температура</span>
          <input
            aria-label="Температура"
            disabled={loadStatus !== 'loaded'}
            max={2}
            min={0}
            onChange={handleTemperatureChange}
            step={0.05}
            type="number"
            value={settings?.temperature ?? 0.7}
          />
        </label>
        <label className={styles.field}>
          <span>Top P</span>
          <input
            aria-label="Top P"
            disabled={loadStatus !== 'loaded'}
            max={1}
            min={0.01}
            onChange={handleTopPChange}
            step={0.01}
            type="number"
            value={settings?.topP ?? 1}
          />
        </label>
      </div>

      <div className={styles.messageList} aria-live="polite">
        {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
        {loadStatus === 'error' ? (
          <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
        ) : null}
        {loadStatus === 'loaded' && sortedMessages.length === 0 ? (
          <p className={styles.emptyAssistant}>История диалога пуста.</p>
        ) : null}
        {sortedMessages.map((message) => (
          <article className={styles.chatMessage} data-role={message.role} key={message.id}>
            <strong>{getMessageRoleLabel(message.role)}</strong>
            <p>{message.content}</p>
          </article>
        ))}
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
          placeholder="Сообщение ассистенту"
          surfaceClassName={styles.composerSurface}
          trailingActionsClassName={styles.composerTrailingActions}
          value={assistantInput}
          leadingActions={
            <button
              aria-label={`Текущая модель: ${
                selectedProvider ? `${selectedProvider.name} / ${modelLabel}` : modelLabel
              }`}
              className={styles.modelPill}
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

  return window.infinity.sessions.create({
    projectId: project.id,
    title: DRAFT_ASSISTANT_TITLE,
    settings: {
      createdBy: 'story-draft-screen',
      prompts: {
        systemPrompt: buildDraftAssistantPrompt(project, draftMarkdown),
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

function buildDraftAssistantPrompt(project: StoryProject, draftMarkdown: string): string {
  return [
    'Ты AI ассистент черновика интерактивной истории.',
    'Работай с Markdown-канвасом пользователя: помогай развивать завязку, структуру, тон, персонажей и вопросы для следующей конфигурации истории.',
    'Если предлагаешь замену или вставку, давай готовый Markdown-фрагмент и коротко объясняй, куда его поставить.',
    'Не делай вид, что уже изменил черновик сам: текущий интерфейс применяет правки через пользователя.',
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

function buildRuntimeSettings(
  settings: ProjectAiChatSettings | null,
): IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'] | undefined {
  if (settings === null || settings.providerId === null || settings.chatModelId === null) {
    return undefined;
  }

  return {
    providerId: settings.providerId,
    chatModelId: settings.chatModelId,
    temperature: settings.temperature,
    topP: settings.topP,
  };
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
