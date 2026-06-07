import type { IpcRequest, IpcResponse, JsonValue } from '@shared/ipc';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import type { StoryHubLayerId } from './story-project-hub-map-model';

export type StoryAssistantScopeId = StoryHubLayerId | 'relations';
export type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;
export type StoryHubAssistantSession = {
  readonly id: string;
  readonly settings?: JsonValue;
};
export type StoryHubToolMessageInput = Omit<IpcRequest<'chatRuntime:sendMessage'>, 'contextMode'>;
export type StoryHubToolMessageResult = Pick<
  IpcResponse<'chatRuntime:sendMessage'>,
  'assistantMessage'
>;

type StoryHubAssistantActions<
  TSession extends StoryHubAssistantSession,
  TSendResult extends StoryHubToolMessageResult,
> = {
  readonly createCreativeRuntimeSettings: (
    settings: StoryAssistantRuntimeSettings,
  ) => StoryAssistantRuntimeSettings;
  readonly createLowPrecisionRuntimeSettings: (
    settings: StoryAssistantRuntimeSettings,
  ) => StoryAssistantRuntimeSettings;
  readonly ensureAssistantSession: (
    input: Omit<EnsureStoryHubLayerAssistantSessionInput<TSession>, 'createSession'>,
  ) => Promise<TSession>;
  readonly sendToolMessage: (input: StoryHubToolMessageInput) => Promise<TSendResult>;
  readonly updateSessionPrompt: (input: StoryHubAssistantPromptUpdateInput) => Promise<void>;
};

type StoryHubAssistantActionDependencies<
  TSession extends StoryHubAssistantSession,
  TSendResult extends StoryHubToolMessageResult,
> = {
  readonly createSession: (input: IpcRequest<'sessions:create'>) => Promise<TSession>;
  readonly sendMessage: (input: IpcRequest<'chatRuntime:sendMessage'>) => Promise<TSendResult>;
  readonly updateSession: (input: IpcRequest<'sessions:update'>) => Promise<unknown>;
};

type EnsureStoryHubLayerAssistantSessionInput<TSession extends StoryHubAssistantSession> = {
  readonly createSession: (input: IpcRequest<'sessions:create'>) => Promise<TSession>;
  readonly layerId: StoryAssistantScopeId;
  readonly projectId: string;
  readonly sessions: readonly TSession[];
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly systemPrompt: string;
};

type StoryHubAssistantPromptUpdateInput = {
  readonly sessionId: string;
  readonly systemPrompt: string;
};

export function createStoryHubAssistantActions<
  TSession extends StoryHubAssistantSession,
  TSendResult extends StoryHubToolMessageResult,
>({
  createSession,
  sendMessage,
  updateSession,
}: StoryHubAssistantActionDependencies<TSession, TSendResult>): StoryHubAssistantActions<
  TSession,
  TSendResult
> {
  return {
    createCreativeRuntimeSettings: createCreativeStoryHubRuntimeSettings,
    createLowPrecisionRuntimeSettings: createLowPrecisionStoryHubRuntimeSettings,
    ensureAssistantSession: (input) =>
      ensureStoryHubLayerAssistantSession({
        ...input,
        createSession,
      }),
    sendToolMessage: (input) =>
      sendStoryHubToolMessage({
        input,
        sendMessage,
      }),
    updateSessionPrompt: (input) =>
      updateStoryHubAssistantSessionPrompt({
        ...input,
        updateSession,
      }),
  };
}

export function createLowPrecisionStoryHubRuntimeSettings(
  baseSettings: StoryAssistantRuntimeSettings,
): StoryAssistantRuntimeSettings {
  if (baseSettings === undefined) {
    return undefined;
  }

  return {
    ...baseSettings,
    maxTokens: baseSettings.maxTokens ?? 3072,
    temperature: 0.2,
    topP: Math.min(baseSettings.topP ?? 0.9, 0.9),
  };
}

export function createCreativeStoryHubRuntimeSettings(
  baseSettings: StoryAssistantRuntimeSettings,
): StoryAssistantRuntimeSettings {
  if (baseSettings === undefined) {
    return undefined;
  }

  return {
    ...baseSettings,
    frequencyPenalty: baseSettings.frequencyPenalty ?? 0.25,
    maxTokens: baseSettings.maxTokens ?? 4096,
    presencePenalty: baseSettings.presencePenalty ?? 0.45,
    repeatPenalty: baseSettings.repeatPenalty ?? 1.08,
    temperature: 0.9,
    topK: baseSettings.topK ?? 90,
    topP: 0.97,
  };
}

export async function sendStoryHubToolMessage<TSendResult extends StoryHubToolMessageResult>({
  input,
  sendMessage,
}: {
  readonly input: StoryHubToolMessageInput;
  readonly sendMessage: (input: IpcRequest<'chatRuntime:sendMessage'>) => Promise<TSendResult>;
}): Promise<TSendResult> {
  return await sendMessage({
    ...input,
    contextMode: 'stateless',
  });
}

export async function updateStoryHubAssistantSessionPrompt({
  sessionId,
  systemPrompt,
  updateSession,
}: StoryHubAssistantPromptUpdateInput & {
  readonly updateSession: (input: IpcRequest<'sessions:update'>) => Promise<unknown>;
}): Promise<void> {
  await updateSession({
    id: sessionId,
    settings: {
      prompts: {
        systemPrompt,
      },
    },
  });
}

export async function ensureStoryHubLayerAssistantSession<
  TSession extends StoryHubAssistantSession,
>({
  createSession,
  layerId,
  projectId,
  sessions,
  sessionKind,
  sessionTitle,
  systemPrompt,
}: EnsureStoryHubLayerAssistantSessionInput<TSession>): Promise<TSession> {
  const existingSession = findStoryHubLayerAssistantSession(sessions, { layerId, sessionKind });

  if (existingSession !== null) {
    return existingSession;
  }

  return await createSession({
    projectId,
    title: sessionTitle,
    settings: {
      createdBy: 'story-hub',
      prompts: {
        systemPrompt,
      },
      settingsVersion: 1,
      storyLayerAssistant: {
        kind: sessionKind,
        layerId,
        version: 1,
      },
    },
  });
}

export function findStoryHubLayerAssistantSession<TSession extends StoryHubAssistantSession>(
  sessions: readonly TSession[],
  {
    layerId,
    sessionKind,
  }: {
    readonly layerId: StoryAssistantScopeId;
    readonly sessionKind: string;
  },
): TSession | null {
  return (
    sessions.find((session) => {
      const settings = toRecord(session.settings);
      const marker = toRecord(settings.storyLayerAssistant);

      return (
        getRecordString(marker, 'kind') === sessionKind &&
        getRecordString(marker, 'layerId') === layerId
      );
    }) ?? null
  );
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}
