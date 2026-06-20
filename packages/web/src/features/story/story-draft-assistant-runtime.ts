import type { IpcResponse } from '@shared/ipc';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import {
  inferExplicitDraftPatchRoute,
  parseDraftAssistantRoute,
} from './story-draft-assistant-tools';
import {
  DRAFT_ASSISTANT_KIND,
  DRAFT_ASSISTANT_TITLE,
  DRAFT_ASSISTANT_WORKER_KIND,
  DRAFT_FORMATTER_MAX_TOKENS,
  DRAFT_ROUTER_MAX_TOKENS,
  buildDraftCreativePatchPrompt,
  buildDraftDiscussionPrompt,
  buildDraftFormatterPrompt,
  buildDraftRouterPrompt,
  buildPreciseDraftRuntimeSettings,
  formatDraftCreativeUserMessage,
  isDraftAssistantSession,
  type DraftAssistantMessage,
  type DraftAssistantSession,
  type ProjectAiChatSettings,
  type ProviderModel,
  type RuntimeSettings,
  type StoryProject,
} from './story-draft-assistant-drawer-model';

export async function ensureDraftAssistantSession({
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

export function createDraftAssistantSession({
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

export async function resolveDraftAssistantRoute({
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
  const explicitPatchRoute = inferExplicitDraftPatchRoute(content);

  if (explicitPatchRoute !== null) {
    return explicitPatchRoute;
  }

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

export async function sendDraftDiscussionMessage({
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

export async function sendDraftPatchPipelineMessage({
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

export async function regenerateDraftDiscussionMessage({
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

export async function regenerateDraftPatchPipelineMessage({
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

export async function runDraftWorkerCompletion({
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

export async function replaceAssistantMessageContent(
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

export async function loadChatModels(providerId: string): Promise<readonly ProviderModel[]> {
  const providerSelections = await window.infinity.models.getProviderSelections({ providerId });

  return providerSelections.selectedModels.filter((model) => model.modelType === 'chat');
}
