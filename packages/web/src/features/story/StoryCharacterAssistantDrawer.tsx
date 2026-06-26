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
import type { IpcResponse } from '@shared/ipc';
import {
  buildEntityAssistantPrompt,
  buildEntityAssistantSessionCreateInput,
  clamp,
  formatCharacterContextResponse,
  getAssistantCopy,
  getLatestCompleteAssistantMessage,
  isCharacterAssistantSession,
  parseEntityAgentPatchToolCall,
  parseEntityBeliefPatchToolCall,
  parseEntityContextRequestToolCall,
  parseEntityProfilePatchToolCall,
  replaceRegeneratedAssistantMessage,
  type CharacterAssistantEntityDetail,
  type CharacterAssistantExtraContext,
  type CharacterAssistantMessage,
  type CharacterAssistantSession,
  type EntityAgentPatchToolCall,
  type EntityAssistantKind,
  type EntityBeliefPatchToolCall,
  type EntityContextRequestToolCall,
  type EntityProfilePatchToolCall,
  type LoadStatus,
  type ProjectAiChatSettings,
  type Provider,
  type ProviderModel,
  type StoryCharacterAssistantProfile,
  type StoryProject,
} from './story-character-assistant-drawer-model';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];

const MAX_CONTEXT_REQUEST_ROUNDS = 3;
const MAX_CONTEXT_REQUEST_ENTITIES = 12;
import {
  StoryCharacterAssistantDrawerView,
  type ProfileProposalMessageStatus,
} from './story-character-assistant-drawer-ui';

type StoryCharacterAssistantDrawerProps = {
  readonly assistantKind?: EntityAssistantKind;
  readonly characterId: string;
  readonly chatKey: string;
  readonly onClose: () => void;
  readonly onAgentProposal?: (toolCall: EntityAgentPatchToolCall) => boolean;
  readonly onBeliefProposal?: (toolCall: EntityBeliefPatchToolCall) => boolean;
  readonly onProfileProposal: (toolCall: EntityProfilePatchToolCall) => boolean;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
  readonly projectId: string;
};

export function StoryCharacterAssistantDrawer({
  assistantKind = 'character',
  characterId,
  chatKey,
  onClose,
  onAgentProposal,
  onBeliefProposal,
  onProfileProposal,
  profile,
  project,
  projectId,
}: StoryCharacterAssistantDrawerProps): JSX.Element {
  const assistantCopy = getAssistantCopy(assistantKind);
  const profileRef = useRef(profile);
  const entitiesRef = useRef<readonly StoryCodexEntity[]>([]);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<CharacterAssistantSession | null>(null);
  const [clearRequested, setClearRequested] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [messages, setMessages] = useState<readonly CharacterAssistantMessage[]>([]);
  const [models, setModels] = useState<readonly ProviderModel[]>([]);
  const [proposalMessageStatuses, setProposalMessageStatuses] = useState<
    Readonly<Record<string, ProfileProposalMessageStatus>>
  >({});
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
  const modelPillAriaLabel = `Текущая модель: ${
    selectedProvider ? `${selectedProvider.name} / ${modelLabel}` : modelLabel
  }`;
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
        const [sessions, loadedSettings, loadedProviders, loadedEntities] = await Promise.all([
          window.infinity.sessions.list({ projectId }),
          window.infinity.projectAiChats.getSettings({
            projectId,
            chatKey,
          }),
          window.infinity.providers.list(),
          assistantKind === 'character'
            ? window.infinity.storyCodex
                .listEntities({ projectId })
                .catch((): readonly StoryCodexEntity[] => [])
            : Promise.resolve<readonly StoryCodexEntity[]>([]),
        ]);

        entitiesRef.current = loadedEntities;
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
            systemPrompt: buildEntityAssistantPrompt(
              assistantKind,
              project,
              profileRef.current,
              buildExtraContext(),
            ),
          },
        },
      });

      const runtimeSettings = buildStoryAssistantRuntimeSettings(settingsRef.current);
      let result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId: assistantSession.id,
        content,
        ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
      });

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
      );

      // On-request context: if the assistant asked for the draft or other entities, feed the data
      // back as a follow-up message and let it continue. Bounded so a confused model can't loop.
      for (let round = 0; round < MAX_CONTEXT_REQUEST_ROUNDS; round += 1) {
        const contextRequest = parseEntityContextRequestToolCall(
          assistantKind,
          result.assistantMessage.content,
        );

        if (contextRequest === null) {
          break;
        }

        result = await window.infinity.chatRuntime.sendMessage({
          projectId,
          sessionId: assistantSession.id,
          content: buildContextFollowUpContent(contextRequest),
          ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
        });

        setMessages((current) =>
          mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
        );
      }

      applyResponseToolCalls(result.assistantMessage);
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
            systemPrompt: buildEntityAssistantPrompt(
              assistantKind,
              project,
              profileRef.current,
              buildExtraContext(),
            ),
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

      applyResponseToolCalls(result.assistantMessage);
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
      <StoryCharacterAssistantDrawerView
        assistantInput={assistantInput}
        assistantKind={assistantKind}
        assistantKicker={assistantCopy.kicker}
        assistantSessionReady={assistantSession !== null}
        canSend={canSend}
        clearRequested={clearRequested}
        isRegenerating={isRegenerating}
        isSending={isSending}
        latestAssistantMessageId={latestAssistantMessage?.id ?? null}
        loadStatus={loadStatus}
        messages={sortedMessages}
        modelPill={{
          ariaLabel: modelPillAriaLabel,
          modelLabel,
        }}
        onAssistantInputChange={setAssistantInput}
        onClearCancel={() => setClearRequested(false)}
        onClearConfirm={() => void handleClearAssistantChat()}
        onClose={onClose}
        onOpenSettings={() => setSettingsOpen(true)}
        onRegenerate={(message) => void handleRegenerateAssistantMessage(message)}
        onRequestClear={() => setClearRequested(true)}
        onSubmit={handleAssistantSubmit}
        proposalMessageStatuses={proposalMessageStatuses}
        requestPending={requestPending}
        runtimeError={runtimeError}
        settingsOpen={settingsOpen}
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

  function recordProposalStatus(messageId: string, hasApplicableChanges: boolean): void {
    setProposalMessageStatuses((current) => ({
      ...current,
      [messageId]: hasApplicableChanges ? 'available' : 'empty',
    }));
  }

  function applyResponseToolCalls(assistantMessage: CharacterAssistantMessage): void {
    const toolCall = parseEntityProfilePatchToolCall(assistantKind, assistantMessage.content);

    if (toolCall !== null) {
      recordProposalStatus(assistantMessage.id, onProfileProposal(toolCall));
      return;
    }

    const agentToolCall = parseEntityAgentPatchToolCall(assistantKind, assistantMessage.content);

    if (agentToolCall !== null) {
      recordProposalStatus(assistantMessage.id, onAgentProposal?.(agentToolCall) ?? false);
      return;
    }

    const beliefToolCall = parseEntityBeliefPatchToolCall(assistantKind, assistantMessage.content);

    if (beliefToolCall !== null) {
      recordProposalStatus(assistantMessage.id, onBeliefProposal?.(beliefToolCall) ?? false);
    }
  }

  function buildExtraContext(): CharacterAssistantExtraContext | undefined {
    if (assistantKind !== 'character') {
      return undefined;
    }

    return {
      draftAvailable: (project.storySetup?.draftMarkdown ?? '').trim().length > 0,
      roster: entitiesRef.current
        .filter((entity) => entity.id !== characterId)
        .map((entity) => ({
          kindId: entity.kindId,
          label: entity.label,
          refSlug: entity.refSlug,
          summary: entity.summary,
        })),
    };
  }

  function buildContextFollowUpContent(request: EntityContextRequestToolCall): string {
    const draftMarkdown = request.draft ? (project.storySetup?.draftMarkdown ?? '') : null;
    const others = entitiesRef.current.filter((entity) => entity.id !== characterId);
    const missing: string[] = [];
    const resolved: StoryCodexEntity[] = [];

    if (request.allEntities) {
      resolved.push(...others);
    } else {
      for (const ref of request.entities) {
        const match = others.find((entity) => matchesEntityRef(entity, ref));

        if (match === undefined) {
          missing.push(ref);
        } else if (!resolved.some((entity) => entity.id === match.id)) {
          resolved.push(match);
        }
      }
    }

    const entities: CharacterAssistantEntityDetail[] = resolved
      .slice(0, MAX_CONTEXT_REQUEST_ENTITIES)
      .map((entity) => ({
        attributes: flattenEntityAttributes(entity.attributes),
        kindId: entity.kindId,
        label: entity.label,
        refSlug: entity.refSlug,
        summary: entity.summary,
        visibility: entity.visibility,
      }));

    return formatCharacterContextResponse({ draftMarkdown, entities, missing });
  }
}

function matchesEntityRef(entity: StoryCodexEntity, ref: string): boolean {
  const normalized = ref.trim().toLocaleLowerCase('ru-RU');

  if (normalized.length === 0) {
    return false;
  }

  return (
    entity.refSlug.toLocaleLowerCase('ru-RU') === normalized ||
    entity.label.toLocaleLowerCase('ru-RU') === normalized ||
    (entity.name ?? '').toLocaleLowerCase('ru-RU') === normalized
  );
}

function flattenEntityAttributes(attributes: unknown): Record<string, string> {
  if (typeof attributes !== 'object' || attributes === null || Array.isArray(attributes)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, value] of Object.entries(attributes)) {
    if (typeof value === 'string') {
      result[key] = value;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      result[key] = String(value);
    } else if (Array.isArray(value)) {
      const joined = value
        .filter(
          (item): item is string | number | boolean =>
            typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean',
        )
        .join('; ');

      if (joined.length > 0) {
        result[key] = joined;
      }
    }
  }

  return result;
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

async function loadChatModels(providerId: string): Promise<readonly ProviderModel[]> {
  const providerSelections = await window.infinity.models.getProviderSelections({ providerId });

  return providerSelections.selectedModels.filter((model) => model.modelType === 'chat');
}
