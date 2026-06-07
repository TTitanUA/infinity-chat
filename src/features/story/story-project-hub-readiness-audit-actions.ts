import type { IpcRequest, IpcResponse, JsonValue } from '@shared/ipc';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import {
  getRecordString,
  toRecord,
  type StoryCodexEntity,
  type StoryCodexRelation,
  type StorySetup,
} from './story-project-hub-map-model';
import {
  createStoryReadinessAuditSystemPrompt,
  createStoryReadinessAuditUserPrompt,
} from './story-project-hub-readiness-audit-prompts';

export const STORY_READINESS_AUDIT_CHAT_KEY = 'story-readiness-audit';
export const STORY_READINESS_AUDIT_SESSION_KIND = 'story-readiness-audit';
export const STORY_READINESS_AUDIT_SESSION_TITLE = 'AI аудит: готовность к сценам';

const STORY_READINESS_AUDIT_RUNNING_MESSAGE = 'Проверяю готовность истории к первым сценам.';
const STORY_READINESS_AUDIT_FAILURE_MESSAGE = 'Не удалось выполнить аудит готовности к сценам.';

type StoryProject = Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>;
type StoryAssistantSettings = IpcResponse<'projectAiChats:getSettings'>;
type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;
type StoryReadinessAuditSession = {
  readonly id: string;
  readonly settings?: JsonValue;
};
type StoryReadinessAuditState =
  | {
      readonly content: string;
      readonly stage: 'done';
    }
  | {
      readonly message: string;
      readonly stage: 'error' | 'running';
    };
type StoryReadinessAuditActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type EnsureStoryReadinessAuditSessionInput<TSession extends StoryReadinessAuditSession> = {
  readonly createSession: (input: IpcRequest<'sessions:create'>) => Promise<TSession>;
  readonly projectId: string;
  readonly sessions: readonly TSession[];
  readonly systemPrompt: string;
};

export type StoryHubReadinessAuditFlowInput<TSession extends StoryReadinessAuditSession> = {
  readonly createLowPrecisionRuntimeSettings: (
    settings: StoryAssistantRuntimeSettings,
  ) => StoryAssistantRuntimeSettings;
  readonly createSession: (input: IpcRequest<'sessions:create'>) => Promise<TSession>;
  readonly ensureAuditSession?: (
    input: EnsureStoryReadinessAuditSessionInput<TSession>,
  ) => Promise<TSession>;
  readonly getAssistantSettings: (input: {
    readonly chatKey: string;
    readonly projectId: string;
  }) => Promise<StoryAssistantSettings>;
  readonly isBusy: boolean;
  readonly listEntities: (input: {
    readonly projectId: string;
  }) => Promise<readonly StoryCodexEntity[]>;
  readonly listSessions: (input: {
    readonly projectId: string;
  }) => Promise<readonly TSession[]>;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly relations: readonly StoryCodexRelation[];
  readonly sendToolMessage: (input: {
    readonly content: string;
    readonly projectId: string;
    readonly runtimeSettings: IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];
    readonly sessionId: string;
  }) => Promise<Pick<IpcResponse<'chatRuntime:sendMessage'>, 'assistantMessage'>>;
  readonly setActionStatus: (status: StoryReadinessAuditActionStatus | null) => void;
  readonly setIsBusy: (isBusy: boolean) => void;
  readonly setReadinessAuditState: (state: StoryReadinessAuditState) => void;
  readonly storySetup: StorySetup;
  readonly updateSessionPrompt: (input: {
    readonly sessionId: string;
    readonly systemPrompt: string;
  }) => Promise<void>;
};

export async function runStoryHubReadinessAuditFlow<
  TSession extends StoryReadinessAuditSession,
>({
  createLowPrecisionRuntimeSettings,
  createSession,
  ensureAuditSession = ensureStoryReadinessAuditSession,
  getAssistantSettings,
  isBusy,
  listEntities,
  listSessions,
  project,
  projectId,
  relations,
  sendToolMessage,
  setActionStatus,
  setIsBusy,
  setReadinessAuditState,
  storySetup,
  updateSessionPrompt,
}: StoryHubReadinessAuditFlowInput<TSession>): Promise<void> {
  if (isBusy) {
    return;
  }

  setIsBusy(true);
  setActionStatus(null);
  setReadinessAuditState({
    message: STORY_READINESS_AUDIT_RUNNING_MESSAGE,
    stage: 'running',
  });

  try {
    const [assistantSessions, assistantSettings, currentEntities] = await Promise.all([
      listSessions({ projectId }),
      getAssistantSettings({
        chatKey: STORY_READINESS_AUDIT_CHAT_KEY,
        projectId,
      }),
      listEntities({ projectId }),
    ]);
    const systemPrompt = createStoryReadinessAuditSystemPrompt({ project });
    const assistantSession = await ensureAuditSession({
      createSession,
      projectId,
      sessions: assistantSessions,
      systemPrompt,
    });

    await updateSessionPrompt({
      sessionId: assistantSession.id,
      systemPrompt,
    });

    const runtimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
    const result = await sendToolMessage({
      content: createStoryReadinessAuditUserPrompt({
        entities: currentEntities,
        project,
        relations,
        storySetup,
      }),
      projectId,
      runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      sessionId: assistantSession.id,
    });

    setReadinessAuditState({
      content: result.assistantMessage.content.trim(),
      stage: 'done',
    });
  } catch {
    setReadinessAuditState({
      message: STORY_READINESS_AUDIT_FAILURE_MESSAGE,
      stage: 'error',
    });
    setActionStatus({
      message: STORY_READINESS_AUDIT_FAILURE_MESSAGE,
      tone: 'danger',
    });
  } finally {
    setIsBusy(false);
  }
}

export async function ensureStoryReadinessAuditSession<
  TSession extends StoryReadinessAuditSession,
>({
  createSession,
  projectId,
  sessions,
  systemPrompt,
}: EnsureStoryReadinessAuditSessionInput<TSession>): Promise<TSession> {
  const existingSession = findStoryReadinessAuditSession(sessions);

  if (existingSession !== null) {
    return existingSession;
  }

  return await createSession({
    projectId,
    title: STORY_READINESS_AUDIT_SESSION_TITLE,
    settings: {
      createdBy: 'story-hub',
      prompts: {
        systemPrompt,
      },
      settingsVersion: 1,
      storyReadinessAudit: {
        kind: STORY_READINESS_AUDIT_SESSION_KIND,
        version: 1,
      },
    },
  });
}

function findStoryReadinessAuditSession<TSession extends StoryReadinessAuditSession>(
  sessions: readonly TSession[],
): TSession | null {
  return (
    sessions.find((session) => {
      const settings = toRecord(session.settings);
      const marker = toRecord(settings.storyReadinessAudit);

      return getRecordString(marker, 'kind') === STORY_READINESS_AUDIT_SESSION_KIND;
    }) ?? null
  );
}
