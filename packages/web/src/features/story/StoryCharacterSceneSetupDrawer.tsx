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
import { StoryAssistantModelSettingsDialog } from './StoryAssistantModelSettingsDialog';
import {
  buildStoryAssistantRuntimeSettings,
  createStoryAssistantPresetPatch,
  mergeStoryAssistantExtraSettings,
} from './story-assistant-model-settings';
import {
  buildCharacterSceneSetupAssistantPrompt,
  type StoryCharacterSceneKnowledge,
  type StoryCharacterSceneSetupProfile,
} from './story-character-scene-setup-assistant-prompt';
import { stripAssistantToolCallJson } from './story-assistant-tool-prose';
import {
  parseCharacterRecallToolCall,
  parseCharacterSceneSetupPatchToolCall,
  type CharacterSceneSetupPatchToolCall,
} from './story-character-scene-setup-assistant-tools';
import {
  buildCharacterSceneSetupSessionCreateInput,
  isCharacterSceneSetupAssistantSession,
} from './story-character-scene-setup-drawer-model';
import {
  clamp,
  getLatestCompleteAssistantMessage,
  replaceRegeneratedAssistantMessage,
  type LoadStatus,
  type ProjectAiChatSettings,
  type Provider,
  type ProviderModel,
  type SceneAssistantMessage,
  type SceneAssistantSession,
  type StoryProject,
} from './story-scene-assistant-drawer-model';
import { StorySceneAssistantDrawerView } from './story-scene-assistant-drawer-ui';

type StoryCharacterSceneSetupDrawerProps = {
  readonly chatKey: string;
  readonly entityId: string;
  readonly onClose: () => void;
  readonly onProposal: (toolCall: CharacterSceneSetupPatchToolCall) => void;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly sceneId: string;
  // Состав сцены из живого черновика: viewer видит свой полный профиль + публичные атрибуты остальных.
  readonly sceneEntityIds: readonly string[];
};

const toolSummaryOf = (content: string): string | null =>
  parseCharacterSceneSetupPatchToolCall(content)?.summary ?? null;

const toolProseOf = (content: string): string =>
  stripAssistantToolCallJson(
    content,
    (candidate) =>
      parseCharacterSceneSetupPatchToolCall(candidate) !== null ||
      parseCharacterRecallToolCall(candidate) !== null,
  );

// Кап на самопроизвольный «добор» воспоминаний за один ход — защита от бесконечного цикла recall'ов.
const MAX_RECALL_ITERATIONS = 2;

// Запрос для сид-RAG: имя/роль + текущие цели + стартовая ситуация (реранкер сопоставляет смысл).
function buildCharacterKnowledgeSeedQuery(profile: StoryCharacterSceneSetupProfile): string {
  return [
    profile.characterName || profile.characterLabel,
    profile.characterLabel,
    profile.goalsText,
    profile.openingSituation,
  ]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join('. ');
}

// Догнанные recall'ом воспоминания подмешиваем в знания персонажа и держим до конца сессии.
function mergeRecalledMemories(
  knowledge: StoryCharacterSceneKnowledge | null,
  recalled: { readonly memories: readonly string[]; readonly canonContext: string | null },
): StoryCharacterSceneKnowledge {
  const base: StoryCharacterSceneKnowledge = knowledge ?? {
    profileContext: null,
    subjectiveContext: null,
    relationFacts: [],
    canonContext: null,
    memories: [],
  };

  return {
    ...base,
    memories: [...new Set([...base.memories, ...recalled.memories])],
    canonContext: recalled.canonContext ?? base.canonContext,
  };
}

export function StoryCharacterSceneSetupDrawer({
  chatKey,
  entityId,
  onClose,
  onProposal,
  profile,
  project,
  projectId,
  sceneId,
  sceneEntityIds,
}: StoryCharacterSceneSetupDrawerProps): JSX.Element {
  const profileRef = useRef(profile);
  const sceneEntityIdsRef = useRef(sceneEntityIds);
  const knowledgeRef = useRef<StoryCharacterSceneKnowledge | null>(null);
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
  const modelPill = {
    ariaLabel: `Текущая модель: ${
      selectedProvider ? `${selectedProvider.name} / ${modelLabel}` : modelLabel
    }`,
    modelLabel,
  };
  const requestPending = isSending || isRegenerating || isClearing;
  const canSend = assistantInput.trim().length > 0 && !requestPending && assistantSession !== null;

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    sceneEntityIdsRef.current = sceneEntityIds;
  }, [sceneEntityIds]);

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
        const setupAssistant = await ensureSetupAssistantSession({
          entityId,
          profile: profileRef.current,
          project,
          sceneId,
          sessions,
        });
        const [messagePage, providerModels, knowledgeResult] = await Promise.all([
          window.infinity.messages.listPage({ sessionId: setupAssistant.id, limit: 50 }),
          loadedSettings.providerId === null
            ? Promise.resolve<readonly ProviderModel[]>([])
            : loadChatModels(loadedSettings.providerId),
          // Срез знаний персонажа (как у НПС в ходе) + сид-RAG. Best-effort: при сбое падаем на
          // карточку из атрибутов (промпт это переживает), чат не ломаем.
          window.infinity.storyRuntime
            .getCharacterSceneKnowledge({
              projectId,
              sessionId: sceneId,
              entityId,
              // Состав сцены: viewer видит свой полный профиль + публичные атрибуты остальных present.
              sceneEntityIds: [...new Set([entityId, ...sceneEntityIdsRef.current])],
              presentEntityIds: [...new Set([entityId, ...sceneEntityIdsRef.current])],
              seedQuery: buildCharacterKnowledgeSeedQuery(profileRef.current),
            })
            .catch(() => null),
        ]);

        if (cancelled) {
          return;
        }

        knowledgeRef.current = knowledgeResult;
        setAssistantSession(setupAssistant);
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
  }, [applySettings, chatKey, entityId, project, projectId, sceneId]);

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
      Pick<ProjectAiChatSettings, 'chatModelId' | 'providerId' | 'settings' | 'temperature' | 'topP'>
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
      await persistSetupSystemPrompt(assistantSession.id);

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
      const finalAssistant = await resolveRecallToolCalls(assistantSession, result.assistantMessage);
      applyToolCall(finalAssistant.content);
      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
    }
  }

  // Системный промпт подготовки с актуальным срезом знаний (включая догнанные recall'ом память/канон).
  async function persistSetupSystemPrompt(sessionId: string): Promise<void> {
    await window.infinity.sessions.update({
      id: sessionId,
      settings: {
        prompts: {
          systemPrompt: buildCharacterSceneSetupAssistantPrompt(
            project,
            profileRef.current,
            knowledgeRef.current,
          ),
        },
      },
    });
  }

  // Агентный «добор»: пока персонаж просит вспомнить (tool recall) — тянем RAG, подмешиваем в знания,
  // обновляем промпт и перегенерируем ответ, чтобы реплика опиралась на вспомнившееся. Кап на итерации.
  async function resolveRecallToolCalls(
    session: SceneAssistantSession,
    message: SceneAssistantMessage,
  ): Promise<SceneAssistantMessage> {
    let current = message;

    for (let iteration = 0; iteration < MAX_RECALL_ITERATIONS; iteration += 1) {
      const recall = parseCharacterRecallToolCall(current.content);

      if (recall === null) {
        return current;
      }

      const recalled = await window.infinity.storyRuntime.recallCharacterMemories({
        projectId,
        sessionId: sceneId,
        entityId,
        query: recall.query,
      });
      knowledgeRef.current = mergeRecalledMemories(knowledgeRef.current, recalled);
      await persistSetupSystemPrompt(session.id);

      const runtimeSettings = buildStoryAssistantRuntimeSettings(settingsRef.current);
      const regenerated = await window.infinity.chatRuntime.regenerateAssistantMessage({
        projectId,
        sessionId: session.id,
        assistantMessageId: current.id,
        instructions: '',
        ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
      });

      setMessages((messages) =>
        replaceRegeneratedAssistantMessage(
          messages,
          regenerated.userMessage,
          regenerated.assistantMessage,
        ),
      );
      current = regenerated.assistantMessage;
    }

    return current;
  }

  async function handleRegenerateAssistantMessage(message: SceneAssistantMessage): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setIsRegenerating(true);
    setRuntimeError(null);

    try {
      await persistSetupSystemPrompt(assistantSession.id);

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
      const finalAssistant = await resolveRecallToolCalls(
        assistantSession,
        result.assistantMessage,
      );
      applyToolCall(finalAssistant.content);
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
      const nextSession = await createSetupAssistantSession({
        entityId,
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

  function applyToolCall(content: string): void {
    const toolCall = parseCharacterSceneSetupPatchToolCall(content);

    if (toolCall !== null) {
      onProposal(toolCall);
    }
  }

  return (
    <>
      <StorySceneAssistantDrawerView
        assistantInput={assistantInput}
        assistantSessionReady={assistantSession !== null}
        canSend={canSend}
        clearRequested={clearRequested}
        isRegenerating={isRegenerating}
        isSending={isSending}
        latestAssistantMessageId={latestAssistantMessage?.id ?? null}
        loadStatus={loadStatus}
        messages={sortedMessages}
        modelPill={modelPill}
        onAssistantInputChange={setAssistantInput}
        onClearCancel={() => setClearRequested(false)}
        onClearConfirm={() => void handleClearAssistantChat()}
        onClose={onClose}
        onOpenSettings={() => setSettingsOpen(true)}
        onRegenerate={(message) => void handleRegenerateAssistantMessage(message)}
        onRequestClear={() => setClearRequested(true)}
        onSubmit={handleAssistantSubmit}
        requestPending={requestPending}
        runtimeError={runtimeError}
        settingsOpen={settingsOpen}
        title="AI ассистент подготовки персонажа"
        toolProseOf={toolProseOf}
        toolSummaryOf={toolSummaryOf}
      />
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

async function ensureSetupAssistantSession({
  entityId,
  profile,
  project,
  sceneId,
  sessions,
}: {
  readonly entityId: string;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
  readonly sessions: readonly SceneAssistantSession[];
}): Promise<SceneAssistantSession> {
  const existingSession = sessions.find((session) =>
    isCharacterSceneSetupAssistantSession(session, sceneId, entityId),
  );

  if (existingSession !== undefined) {
    return existingSession;
  }

  return createSetupAssistantSession({ entityId, profile, project, sceneId });
}

async function createSetupAssistantSession({
  entityId,
  profile,
  project,
  sceneId,
}: {
  readonly entityId: string;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
}): Promise<SceneAssistantSession> {
  return window.infinity.sessions.create(
    buildCharacterSceneSetupSessionCreateInput({ entityId, profile, project, sceneId }),
  );
}

async function loadChatModels(providerId: string): Promise<readonly ProviderModel[]> {
  const providerSelections = await window.infinity.models.getProviderSelections({ providerId });

  return providerSelections.selectedModels.filter((model) => model.modelType === 'chat');
}
