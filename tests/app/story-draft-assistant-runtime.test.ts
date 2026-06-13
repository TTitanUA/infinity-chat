import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import {
  DRAFT_ASSISTANT_KIND,
  DRAFT_ASSISTANT_TITLE,
  DRAFT_ASSISTANT_WORKER_KIND,
} from '@features/story/story-draft-assistant-drawer-model';
import {
  createDraftAssistantSession,
  ensureDraftAssistantSession,
  loadChatModels,
  resolveDraftAssistantRoute,
  sendDraftPatchPipelineMessage,
} from '@features/story/story-draft-assistant-runtime';

type ChatModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type Message = IpcResponse<'messages:listPage'>['messages'][number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type SendMessageInput = IpcRequest<'chatRuntime:sendMessage'>;
type SendMessageResult = IpcResponse<'chatRuntime:sendMessage'>;
type Session = IpcResponse<'sessions:list'>[number];
type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const timestamp = '2026-06-08T14:00:00.000Z';

describe('story draft assistant runtime', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('reuses marked draft assistant sessions', async () => {
    const existingSession = session({
      id: 'draft-assistant-existing',
      settings: {
        storyDraftAssistant: {
          kind: DRAFT_ASSISTANT_KIND,
          version: 1,
        },
      },
    });

    const ensuredSession = await ensureDraftAssistantSession({
      draftMarkdown: '# Черновик',
      project: storyProject(),
      sessions: [session({ id: 'generic-session' }), existingSession],
    });

    expect(ensuredSession).toBe(existingSession);
    expect(window.infinity.sessions.create).not.toHaveBeenCalled();
  });

  it('creates marked draft assistant sessions with discussion prompt', async () => {
    const createdSession = await createDraftAssistantSession({
      draftMarkdown: '# Черновик',
      project: storyProject({ title: 'Тихий город' }),
    });

    expect(createdSession.id).toBe('draft-assistant-created');
    expect(window.infinity.sessions.create).toHaveBeenCalledWith({
      projectId: 'project-1',
      title: DRAFT_ASSISTANT_TITLE,
      settings: {
        createdBy: 'story-draft-screen',
        prompts: {
          systemPrompt: expect.stringContaining('Обсуждай Markdown-канвас'),
        },
        settingsVersion: 1,
        storyDraftAssistant: {
          kind: DRAFT_ASSISTANT_KIND,
          version: 1,
        },
      },
    });
  });

  it('loads only chat provider models for assistant model selection', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      providerId: 'provider-local',
      selectedModels: [
        chatModel({ id: 'chat-main', modelType: 'chat' }),
        chatModel({ id: 'embedding-main', modelType: 'embedding' }),
        chatModel({ id: 'vision-main', modelType: 'vision' }),
      ],
    });

    const models = await loadChatModels('provider-local');

    expect(window.infinity.models.getProviderSelections).toHaveBeenCalledWith({
      providerId: 'provider-local',
    });
    expect(models.map((model) => model.id)).toEqual(['chat-main']);
  });

  it('routes explicit draft completion requests to patch without router downgrade', async () => {
    const sendMessage = vi.mocked(window.infinity.chatRuntime.sendMessage);

    sendMessage.mockResolvedValueOnce(
      sendResult({
        assistantMessage: message({
          content: JSON.stringify({
            intent: 'discuss',
            instruction: 'Уточнить формат дополнения.',
          }),
          id: 'assistant-router',
          sessionId: 'worker-session',
        }),
        runId: 'run-router',
        sessionId: 'worker-session',
      }),
    );

    const route = await resolveDraftAssistantRoute({
      content: 'Дополни черновик согласно указаниям в нем же',
      draftMarkdown:
        '## Черновик\n\nСцена есть.\n\n## Указания\n- Добавить сцену примирения в том же стиле.',
      project: storyProject({ title: 'Лето в деревне' }),
      settings: projectAiChatSettings(),
    });

    expect(route).toEqual({
      intent: 'patch',
      instruction: 'Дополни черновик согласно указаниям в нем же',
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('runs patch pipeline through disposable worker and formatter session without streaming', async () => {
    const sendMessage = vi.mocked(window.infinity.chatRuntime.sendMessage);

    sendMessage
      .mockResolvedValueOnce(
        sendResult({
          assistantMessage: message({
            content: 'Староста хранит древние тайны.',
            id: 'assistant-creative',
            sessionId: 'worker-session',
          }),
          runId: 'run-creative',
          sessionId: 'worker-session',
        }),
      )
      .mockResolvedValueOnce(
        sendResult({
          assistantMessage: message({
            content: JSON.stringify({
              revisedMarkdown: 'Староста хранит древние тайны.',
              summary: 'Уточнил тайну Старосты.',
              tool: 'draft.propose_patch',
            }),
            id: 'assistant-formatter',
            sessionId: 'draft-assistant-session',
          }),
          runId: 'run-formatter',
          sessionId: 'draft-assistant-session',
        }),
      );

    const result = await sendDraftPatchPipelineMessage({
      assistantSession: session({
        id: 'draft-assistant-session',
        settings: {
          storyDraftAssistant: {
            kind: DRAFT_ASSISTANT_KIND,
            version: 1,
          },
        },
      }),
      content: 'Добавь тайну Старосты',
      draftMarkdown: 'Староста хранит тайны.',
      project: storyProject({ title: 'Тихий город' }),
      projectId: 'project-1',
      routeInstruction: 'Добавить Старосте древнюю тайну.',
      settings: projectAiChatSettings(),
    });

    expect(window.infinity.sessions.create).toHaveBeenCalledWith({
      projectId: 'project-1',
      title: 'Служебный ассистент черновика: творческая правка',
      settings: {
        createdBy: 'story-draft-worker',
        prompts: {
          systemPrompt: expect.stringContaining(
            'Верни только полный обновленный Markdown черновика.',
          ),
        },
        settingsVersion: 1,
        storyDraftAssistantWorker: {
          kind: DRAFT_ASSISTANT_WORKER_KIND,
          title: 'творческая правка',
          version: 1,
        },
      },
    });
    expect(window.infinity.sessions.update).toHaveBeenCalledWith({
      id: 'draft-assistant-session',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Результат творческого редактора'),
        },
      },
    });
    expect(window.infinity.sessions.delete).toHaveBeenCalledWith({ id: 'worker-session' });
    expect(sendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Запрос пользователя: Добавь тайну Старосты'),
        projectId: 'project-1',
        sessionId: 'worker-session',
      }),
    );
    expect(sendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: 'Добавь тайну Старосты',
        projectId: 'project-1',
        runtimeSettings: expect.objectContaining({
          maxTokens: 12000,
          temperature: 0.1,
          topP: 0.85,
        }),
        sessionId: 'draft-assistant-session',
      }),
    );
    sendMessage.mock.calls.forEach(([input]) => {
      expect(input).not.toHaveProperty('stream');
      expect(input).not.toHaveProperty('streaming');
    });
    expect(result.runId).toBe('run-formatter');
    expect(result.assistantMessage.id).toBe('assistant-formatter');
  });
});

function mockBridge(): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      chatRuntime: {
        sendMessage: vi.fn<[SendMessageInput], Promise<SendMessageResult>>(),
      },
      models: {
        getProviderSelections: vi.fn(async () => ({
          providerId: 'provider-local',
          selectedModels: [chatModel()],
        })),
      },
      sessions: {
        create: vi.fn(async (input: IpcRequest<'sessions:create'>) =>
          session({
            id: input.title.startsWith('Служебный') ? 'worker-session' : 'draft-assistant-created',
            projectId: input.projectId,
            settings: input.settings,
            title: input.title,
          }),
        ),
        delete: vi.fn(async ({ id }: IpcRequest<'sessions:delete'>) => ({
          id,
          projectId: 'project-1',
        })),
        update: vi.fn(async (input: IpcRequest<'sessions:update'>) =>
          session({
            id: input.id,
            settings: input.settings ?? {},
            title: input.title ?? 'Ассистент черновика',
          }),
        ),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function storyProject(overrides: Partial<StoryProject> = {}): StoryProject {
  return {
    chatModelId: 'model-chat',
    createdAt: timestamp,
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: timestamp,
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    storySetup: {
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
      draftMarkdown: '# Черновик',
    },
    tags: [],
    title: 'История',
    type: 'interactive-story',
    updatedAt: timestamp,
    ...overrides,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: timestamp,
    id: 'session-1',
    lastMessageAt: null,
    projectId: 'project-1',
    settings: {},
    status: 'active',
    title: 'Ассистент',
    updatedAt: timestamp,
    ...overrides,
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    content: 'Ответ',
    createdAt: timestamp,
    id: 'message-1',
    metadata: {},
    orderIndex: 0,
    projectId: 'project-1',
    role: 'assistant',
    sessionId: 'session-1',
    status: 'complete',
    tokenCount: null,
    updatedAt: timestamp,
    ...overrides,
  };
}

function sendResult({
  assistantMessage,
  runId,
  sessionId,
}: {
  readonly assistantMessage: Message;
  readonly runId: string;
  readonly sessionId: string;
}): SendMessageResult {
  return {
    assistantMessage,
    runId,
    userMessage: message({
      content: 'Пользовательский запрос',
      id: `user-${runId}`,
      role: 'user',
      sessionId,
    }),
  };
}

function chatModel(overrides: Partial<ChatModel> = {}): ChatModel {
  return {
    contextWindow: 8192,
    createdAt: timestamp,
    displayName: 'Local Chat',
    id: 'model-chat',
    modelType: 'chat',
    name: 'Local Chat',
    providerId: 'provider-local',
    providerModelId: 'local-chat',
    supportsEmbeddings: false,
    supportsStreaming: true,
    supportsVision: false,
    tokenizerProfile: {
      kind: 'estimated',
    },
    updatedAt: timestamp,
    ...overrides,
  };
}

function projectAiChatSettings(
  overrides: Partial<ProjectAiChatSettings> = {},
): ProjectAiChatSettings {
  return {
    chatKey: 'story-draft',
    chatModelId: 'model-chat',
    createdAt: timestamp,
    id: 'settings-1',
    projectId: 'project-1',
    providerId: 'provider-local',
    settings: {},
    temperature: 0.7,
    topP: 1,
    updatedAt: timestamp,
    ...overrides,
  };
}
