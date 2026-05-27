import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { InfinityQueryProvider, createInfinityQueryClient } from '@app/query';
import { createAppRouter } from '@app/routing/router';
import { useUiStore } from '@app/state';
import { ProjectSettingsOverlay } from '@features/projects/ProjectSettingsOverlay';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Project = NonNullable<IpcResponse<'projects:get'>>;
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Session = IpcResponse<'sessions:list'>[number];
type Message = IpcResponse<'messages:listPage'>['messages'][number];
type MessagePage = IpcResponse<'messages:listPage'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type SearchResult = IpcResponse<'messages:search'>[number];
type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;
type Deferred<T> = {
  readonly promise: Promise<T>;
  readonly reject: (reason?: unknown) => void;
  readonly resolve: (value: T) => void;
};

beforeAll(() => {
  class MockDOMMatrixReadOnly {
    readonly m22: number;

    constructor(transform?: string) {
      const matrixMatch = transform?.match(/matrix\(([^)]+)\)/);
      const matrix3dMatch = transform?.match(/matrix3d\(([^)]+)\)/);
      const scaleMatch = transform?.match(/scale\(([^)]+)\)/);

      if (matrix3dMatch) {
        const values = matrix3dMatch[1]?.split(',').map((value) => Number(value.trim()));

        this.m22 = values?.[5] ?? 1;
        return;
      }

      if (matrixMatch) {
        const values = matrixMatch[1]?.split(',').map((value) => Number(value.trim()));

        this.m22 = values?.[3] ?? 1;
        return;
      }

      this.m22 = scaleMatch ? Number(scaleMatch[1]) : 1;
    }
  }

  class MockResizeObserver {
    readonly #callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
    }

    disconnect(): void {}

    observe(target: Element): void {
      const contentRect = {
        bottom: 820,
        height: 820,
        left: 0,
        right: 1280,
        toJSON: () => ({}),
        top: 0,
        width: 1280,
        x: 0,
        y: 0,
      } satisfies DOMRectReadOnly;

      this.#callback(
        [
          {
            borderBoxSize: [],
            contentBoxSize: [],
            contentRect,
            devicePixelContentBoxSize: [],
            target,
          },
        ],
        this as unknown as ResizeObserver,
      );
    }

    unobserve(): void {}
  }

  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    value: MockResizeObserver,
  });
  Object.defineProperty(window, 'DOMMatrixReadOnly', {
    configurable: true,
    value: MockDOMMatrixReadOnly,
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: MockResizeObserver,
  });
  Object.defineProperty(globalThis, 'DOMMatrixReadOnly', {
    configurable: true,
    value: MockDOMMatrixReadOnly,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 820,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1280,
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 820,
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 1280,
  });
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      bottom: 820,
      height: 820,
      left: 0,
      right: 1280,
      toJSON: () => ({}),
      top: 0,
      width: 1280,
      x: 0,
      y: 0,
    }) satisfies DOMRect;
});

function setupStatus(): IpcResponse<'setup:getStatus'> {
  return {
    configured: true,
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
    embeddings: {
      configured: false,
      count: 0,
    },
    locale: 'ru',
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function healthStatus(): IpcResponse<'health:get'> {
  return {
    backgroundJobs: {
      active: 0,
    },
    database: {
      status: 'ok',
    },
    qdrant: {
      status: 'ok',
    },
    fileVault: {
      status: 'ok',
    },
    embeddings: {
      configured: false,
      count: 0,
    },
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    overall: 'warning',
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:20:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:22:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: ['работа', 'память'],
    title: 'Личный ассистент',
    type: 'chat',
    updatedAt: '2026-05-18T07:22:00.000Z',
    ...overrides,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:20:00.000Z',
    id: 'session-1',
    lastMessageAt: '2026-05-18T07:30:00.000Z',
    projectId: 'project-1',
    settings: {},
    status: 'active',
    title: 'Основная сессия',
    updatedAt: '2026-05-18T07:30:00.000Z',
    ...overrides,
  };
}

function emptyMessagePage(): MessagePage {
  return {
    messages: [],
    pageInfo: {
      hasMoreAfter: false,
      hasMoreBefore: false,
      newestOrderIndex: null,
      oldestOrderIndex: null,
    },
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    content: 'Черновой ответ.',
    createdAt: '2026-05-18T07:31:00.000Z',
    id: 'message-1',
    metadata: {},
    orderIndex: 0,
    projectId: 'project-1',
    role: 'assistant',
    sessionId: 'draft-assistant-session',
    status: 'complete',
    tokenCount: null,
    updatedAt: '2026-05-18T07:31:00.000Z',
    ...overrides,
  };
}

function searchMessage(overrides: Partial<SearchResult['message']> = {}): SearchResult['message'] {
  return {
    id: 'message-search',
    projectId: 'project-1',
    sessionId: 'session-search',
    orderIndex: 5,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ про луну',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:31:00.000Z',
    updatedAt: '2026-05-18T07:31:00.000Z',
    ...overrides,
  };
}

function searchResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    message: searchMessage(),
    rank: -1,
    snippet: 'Нашли \u0002луна\u0003 в проекте',
    contextBefore: [],
    contextAfter: [],
    ...overrides,
  };
}

function memoryItem(overrides: Partial<MemoryItem> = {}): MemoryItem {
  return {
    id: 'memory-1',
    scopeType: 'project',
    projectId: 'project-1',
    sessionId: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Проектная память.',
    sourceType: 'manual',
    sourceMessageId: null,
    sourceFileId: null,
    pinned: false,
    confidence: null,
    metadata: {},
    createdAt: '2026-05-18T07:40:00.000Z',
    updatedAt: '2026-05-18T07:40:00.000Z',
    ...overrides,
  };
}

function projectConfiguration(overrides: Partial<ProjectConfiguration> = {}): ProjectConfiguration {
  return {
    chatModelId: 'model-chat',
    embeddingModelId: null,
    memory: {
      enabled: true,
      scopes: ['user', 'project', 'session', 'file'],
      selectedMemoryIds: [],
      types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
    },
    projectId: 'project-1',
    prompts: {
      systemPrompt: '',
    },
    providerId: 'provider-local',
    rerankerModelId: null,
    ...overrides,
  };
}

function provider(overrides: Partial<Provider> = {}): Provider {
  return {
    baseUrl: 'http://127.0.0.1:1234/v1',
    createdAt: '2026-05-18T07:20:00.000Z',
    enabled: true,
    id: 'provider-local',
    kind: 'openai-compatible',
    name: 'Local Provider',
    settings: {},
    updatedAt: '2026-05-18T07:20:00.000Z',
    ...overrides,
  };
}

function providerModel(overrides: Partial<ProviderModel> = {}): ProviderModel {
  return {
    contextWindow: 8192,
    createdAt: '2026-05-18T07:20:00.000Z',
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
    updatedAt: '2026-05-18T07:20:00.000Z',
    ...overrides,
  };
}

function projectAiChatSettings(
  overrides: Partial<ProjectAiChatSettings> = {},
): ProjectAiChatSettings {
  return {
    chatKey: 'story-draft',
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:20:00.000Z',
    id: 'project-ai-chat-settings-1',
    projectId: 'project-1',
    providerId: 'provider-local',
    settings: {},
    temperature: 0.7,
    topP: 1,
    updatedAt: '2026-05-18T07:20:00.000Z',
    ...overrides,
  };
}

function deferred<T>(): Deferred<T> {
  let resolve: ((value: T) => void) | undefined;
  let reject: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return {
    promise,
    reject: (reason?: unknown) => reject?.(reason),
    resolve: (value: T) => resolve?.(value),
  };
}

function renderProjectRoute({
  initialEntries = ['/projects/project-1'],
  projectConfigurationValue = projectConfiguration(),
  projectValue = project(),
  projectsDelete: projectsDeleteOverride,
  projectsGet,
  projectsSelectStoryTemplate: projectsSelectStoryTemplateOverride,
  projectsUpdateStoryDraft: projectsUpdateStoryDraftOverride,
  projectsUpdateDetails: projectsUpdateDetailsOverride,
  messagesListPage: messagesListPageOverride,
  projectAiChatSettingsValue = projectAiChatSettings(),
  projectAiChatsGetSettings: projectAiChatsGetSettingsOverride,
  projectAiChatsUpdateSettings: projectAiChatsUpdateSettingsOverride,
  providerModelsValue = [providerModel()],
  providersValue = [provider()],
  sessionsValue = [
    session(),
    session({
      id: 'session-archived',
      status: 'archived',
      title: 'Архивная сессия',
    }),
  ],
  sessionsCreate: sessionsCreateOverride,
  sessionsDelete: sessionsDeleteOverride,
  sessionsList: sessionsListOverride,
  sessionsUpdate: sessionsUpdateOverride,
  chatRuntimeRegenerateAssistantMessage: chatRuntimeRegenerateAssistantMessageOverride,
  chatRuntimeSendMessage: chatRuntimeSendMessageOverride,
  searchResults = [],
  storyScenesCreate: storyScenesCreateOverride,
}: {
  readonly initialEntries?: readonly string[];
  readonly projectConfigurationValue?: ProjectConfiguration;
  readonly projectValue?: Project | null;
  readonly projectsDelete?: (
    input: IpcRequest<'projects:delete'>,
  ) => Promise<IpcResponse<'projects:delete'>>;
  readonly projectsGet?: (
    input: IpcRequest<'projects:get'>,
  ) => Promise<IpcResponse<'projects:get'>>;
  readonly projectsSelectStoryTemplate?: (
    input: IpcRequest<'projects:selectStoryTemplate'>,
  ) => Promise<IpcResponse<'projects:selectStoryTemplate'>>;
  readonly projectsUpdateStoryDraft?: (
    input: IpcRequest<'projects:updateStoryDraft'>,
  ) => Promise<IpcResponse<'projects:updateStoryDraft'>>;
  readonly projectsUpdateDetails?: (
    input: IpcRequest<'projects:updateDetails'>,
  ) => Promise<IpcResponse<'projects:updateDetails'>>;
  readonly messagesListPage?: (
    input: IpcRequest<'messages:listPage'>,
  ) => Promise<IpcResponse<'messages:listPage'>>;
  readonly projectAiChatSettingsValue?: ProjectAiChatSettings;
  readonly projectAiChatsGetSettings?: (
    input: IpcRequest<'projectAiChats:getSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:getSettings'>>;
  readonly projectAiChatsUpdateSettings?: (
    input: IpcRequest<'projectAiChats:updateSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:updateSettings'>>;
  readonly providerModelsValue?: readonly ProviderModel[];
  readonly providersValue?: readonly Provider[];
  readonly sessionsValue?: readonly Session[];
  readonly sessionsCreate?: (
    input: IpcRequest<'sessions:create'>,
  ) => Promise<IpcResponse<'sessions:create'>>;
  readonly sessionsDelete?: (
    input: IpcRequest<'sessions:delete'>,
  ) => Promise<IpcResponse<'sessions:delete'>>;
  readonly sessionsList?: (
    input: IpcRequest<'sessions:list'>,
  ) => Promise<IpcResponse<'sessions:list'>>;
  readonly sessionsUpdate?: (
    input: IpcRequest<'sessions:update'>,
  ) => Promise<IpcResponse<'sessions:update'>>;
  readonly chatRuntimeRegenerateAssistantMessage?: (
    input: IpcRequest<'chatRuntime:regenerateAssistantMessage'>,
  ) => Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>>;
  readonly chatRuntimeSendMessage?: (
    input: IpcRequest<'chatRuntime:sendMessage'>,
  ) => Promise<IpcResponse<'chatRuntime:sendMessage'>>;
  readonly searchResults?: readonly SearchResult[];
  readonly storyScenesCreate?: (
    input: IpcRequest<'storyScenes:create'>,
  ) => Promise<IpcResponse<'storyScenes:create'>>;
} = {}) {
  let currentProject = projectValue;
  let currentProjectAiChatSettings = projectAiChatSettingsValue;
  let currentSessions = [...sessionsValue];
  const projectsGetMock = vi.fn(projectsGet ?? (async () => currentProject));
  const projectsUpdateDetails = vi.fn(
    projectsUpdateDetailsOverride ??
      (async (input: IpcRequest<'projects:updateDetails'>) => {
        const updated = {
          ...(currentProject ?? project({ id: input.id })),
          ...('title' in input && input.title !== undefined ? { title: input.title } : {}),
          ...('nsfw' in input && input.nsfw !== undefined ? { nsfw: input.nsfw } : {}),
          ...('status' in input && input.status !== undefined ? { status: input.status } : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Project;

        currentProject = updated;

        return updated;
      }),
  );
  const projectsDelete = vi.fn(
    projectsDeleteOverride ??
      (async (input: IpcRequest<'projects:delete'>) => {
        currentProject = null;

        return { id: input.id };
      }),
  );
  const projectsSelectStoryTemplate = vi.fn(
    projectsSelectStoryTemplateOverride ??
      (async (input: IpcRequest<'projects:selectStoryTemplate'>) => {
        const updated = {
          ...(currentProject ?? project({ id: input.projectId, type: 'interactive-story' })),
          storySetup: {
            draftMarkdown: currentProject?.storySetup?.draftMarkdown ?? '',
            setupPhase: 'drafting',
            templateId: input.templateId,
          },
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Project;

        currentProject = updated;

        return updated;
      }),
  );
  const projectsUpdateStoryDraft = vi.fn(
    projectsUpdateStoryDraftOverride ??
      (async (input: IpcRequest<'projects:updateStoryDraft'>) => {
        const updated = {
          ...(currentProject ?? project({ id: input.projectId, type: 'interactive-story' })),
          storySetup: {
            draftMarkdown: input.draftMarkdown,
            setupPhase: currentProject?.storySetup?.setupPhase ?? 'drafting',
            templateId: currentProject?.storySetup?.templateId ?? 'slice-of-life',
          },
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Project;

        currentProject = updated;

        return updated;
      }),
  );
  const sessionsList = vi.fn(sessionsListOverride ?? (async () => [...currentSessions]));
  const sessionsCreate = vi.fn(
    sessionsCreateOverride ??
      (async (input: IpcRequest<'sessions:create'>) => {
        const created = session({
          id: 'session-new',
          lastMessageAt: null,
          projectId: input.projectId,
          settings: input.settings ?? {},
          title: input.title,
        });

        currentSessions = [created, ...currentSessions];

        return created;
      }),
  );
  const messagesListPage = vi.fn(messagesListPageOverride ?? (async () => emptyMessagePage()));
  const projectAiChatsGetSettings = vi.fn(
    projectAiChatsGetSettingsOverride ?? (async () => currentProjectAiChatSettings),
  );
  const projectAiChatsUpdateSettings = vi.fn(
    projectAiChatsUpdateSettingsOverride ??
      (async (input: IpcRequest<'projectAiChats:updateSettings'>) => {
        currentProjectAiChatSettings = {
          ...currentProjectAiChatSettings,
          ...input,
          updatedAt: '2026-05-18T08:00:00.000Z',
        };

        return currentProjectAiChatSettings;
      }),
  );
  const chatRuntimeSendMessage = vi.fn(
    chatRuntimeSendMessageOverride ??
      (async (input: IpcRequest<'chatRuntime:sendMessage'>) => ({
        assistantMessage: message({
          content: 'Ассистент предложил усилить завязку.',
          id: 'assistant-message',
          orderIndex: 1,
          role: 'assistant',
          sessionId: input.sessionId,
        }),
        runId: 'run-1',
        userMessage: message({
          content: input.content,
          id: 'user-message',
          role: 'user',
          sessionId: input.sessionId,
        }),
      })),
  );
  const chatRuntimeRegenerateAssistantMessage = vi.fn(
    chatRuntimeRegenerateAssistantMessageOverride ??
      (async (input: IpcRequest<'chatRuntime:regenerateAssistantMessage'>) => ({
        assistantMessage: message({
          content: 'Ассистент переписал ответ.',
          id: 'assistant-message-regenerated',
          orderIndex: 1,
          role: 'assistant',
          sessionId: input.sessionId,
        }),
        runId: 'run-regenerated',
        userMessage: message({
          content: 'Повтори запрос.',
          id: 'user-message',
          orderIndex: 0,
          role: 'user',
          sessionId: input.sessionId,
        }),
      })),
  );
  const storyScenesCreate = vi.fn(
    storyScenesCreateOverride ??
      (async (input: IpcRequest<'storyScenes:create'>) => {
        const created = session({
          id: 'scene-new',
          lastMessageAt: null,
          projectId: input.projectId,
          title: input.title,
        });

        currentSessions = [created, ...currentSessions];

        return created;
      }),
  );
  const sessionsUpdate = vi.fn(
    sessionsUpdateOverride ??
      (async (input: IpcRequest<'sessions:update'>) => {
        const current =
          currentSessions.find((item) => item.id === input.id) ?? session({ id: input.id });
        const updated = {
          ...current,
          ...('status' in input && input.status !== undefined ? { status: input.status } : {}),
          ...('title' in input && input.title !== undefined ? { title: input.title } : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Session;

        currentSessions = currentSessions.map((item) => (item.id === input.id ? updated : item));

        return updated;
      }),
  );
  const sessionsDelete = vi.fn(
    sessionsDeleteOverride ??
      (async (input: IpcRequest<'sessions:delete'>) => {
        const removed = currentSessions.find((item) => item.id === input.id);

        currentSessions = currentSessions.filter((item) => item.id !== input.id);

        return {
          id: input.id,
          projectId: removed?.projectId ?? 'project-1',
        };
      }),
  );
  const messagesSearch = vi.fn(async () => [...searchResults]);
  const memoryListProjectMemory = vi.fn(async () => [memoryItem()]);
  const journalList = vi.fn(async () => ({ entries: [], nextCursor: null }));

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        complete: vi.fn().mockResolvedValue(setupStatus()),
        getStatus: vi.fn().mockResolvedValue(setupStatus()),
      },
      health: {
        get: vi.fn().mockResolvedValue(healthStatus()),
      },
      jobs: {
        listActive: vi.fn().mockResolvedValue([]),
      },
      messages: {
        append: vi.fn(),
        getAround: vi.fn().mockResolvedValue(emptyMessagePage()),
        listPage: messagesListPage,
        listRecent: vi.fn().mockResolvedValue([]),
        search: messagesSearch,
      },
      chatRuntime: {
        onStreamEvent: vi.fn().mockReturnValue(vi.fn()),
        regenerateAssistantMessage: chatRuntimeRegenerateAssistantMessage,
        sendMessage: chatRuntimeSendMessage,
      },
      projectAiChats: {
        getSettings: projectAiChatsGetSettings,
        updateSettings: projectAiChatsUpdateSettings,
      },
      projects: {
        delete: projectsDelete,
        get: projectsGetMock,
        getConfiguration: vi.fn(async () => projectConfigurationValue),
        list: vi.fn().mockResolvedValue(currentProject ? [currentProject] : []),
        selectStoryTemplate: projectsSelectStoryTemplate,
        updateDetails: projectsUpdateDetails,
        updateStoryDraft: projectsUpdateStoryDraft,
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) => input,
        ),
      },
      models: {
        getProviderSelections: vi.fn(async (input: { readonly providerId: string }) => ({
          defaultChatModelId: null,
          defaultEmbeddingModelId: null,
          defaultRerankerModelId: null,
          providerId: input.providerId,
          selectedModels: providerModelsValue.filter(
            (model) => model.providerId === input.providerId,
          ),
        })),
      },
      sessions: {
        create: sessionsCreate,
        delete: sessionsDelete,
        get: vi.fn(
          async (input: IpcRequest<'sessions:get'>) =>
            currentSessions.find((item) => item.id === input.id) ?? null,
        ),
        list: sessionsList,
        update: sessionsUpdate,
      },
      storyScenes: {
        create: storyScenesCreate,
        updatePreparation: vi.fn(),
        confirmPreparation: vi.fn(),
      },
      providers: {
        list: vi.fn().mockResolvedValue([...providersValue]),
        listModels: vi.fn().mockResolvedValue([]),
        probeOpenAiCompatible: vi.fn().mockResolvedValue({ chatModelCount: 1, modelCount: 1 }),
        saveOpenAiCompatible: vi.fn(),
        syncModels: vi.fn().mockResolvedValue([]),
      },
      memory: {
        listProjectMemory: memoryListProjectMemory,
        listCandidates: vi.fn(async () => []),
        listEvents: vi.fn(async () => []),
        createManual: vi.fn(async () => memoryItem({ id: 'memory-created' })),
        update: vi.fn(async (input: IpcRequest<'memory:update'>) =>
          memoryItem({ id: input.id, pinned: input.pinned ?? false }),
        ),
        delete: vi.fn(async (input: IpcRequest<'memory:delete'>) => memoryItem({ id: input.id })),
        approveCandidate: vi.fn(async () => memoryItem({ id: 'memory-approved' })),
        rejectCandidate: vi.fn(async () => ({
          id: 'candidate-rejected',
          scopeType: 'project',
          projectId: 'project-1',
          sessionId: null,
          type: 'fact',
          content: 'Отклонено.',
          confidence: null,
          sourceType: 'message',
          sourceMessageId: null,
          sourceFileId: null,
          status: 'rejected',
          metadata: {},
          createdAt: '2026-05-18T07:41:00.000Z',
          updatedAt: '2026-05-18T07:41:00.000Z',
        })),
        extractCandidates: vi.fn(),
      },
      journal: {
        list: journalList,
        clear: vi.fn(async () => ({ deletedCount: 0 })),
      },
      windowControls: {
        close: vi.fn().mockResolvedValue(undefined),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn().mockResolvedValue(undefined),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
      },
    } satisfies Partial<ElectronBridge>,
  });

  const router = createAppRouter(createMemoryHistory({ initialEntries: [...initialEntries] }));

  const view = render(
    <InfinityQueryProvider>
      <RouterProvider router={router} />
    </InfinityQueryProvider>,
  );

  return {
    router,
    journalList,
    memoryListProjectMemory,
    messagesSearch,
    projectsDelete,
    projectsSelectStoryTemplate,
    projectAiChatsGetSettings,
    projectAiChatsUpdateSettings,
    projectsUpdateDetails,
    projectsUpdateStoryDraft,
    messagesListPage,
    chatRuntimeRegenerateAssistantMessage,
    chatRuntimeSendMessage,
    sessionsCreate,
    sessionsDelete,
    sessionsList,
    sessionsUpdate,
    storyScenesCreate,
    unmount: view.unmount,
  };
}

function renderProjectSettingsOverlay({
  projectRef = { current: project() },
  projectsDelete: projectsDeleteOverride,
  projectsUpdateDetails: projectsUpdateDetailsOverride,
}: {
  readonly projectRef?: { current: Project | null };
  readonly projectsDelete?: (
    input: IpcRequest<'projects:delete'>,
  ) => Promise<IpcResponse<'projects:delete'>>;
  readonly projectsUpdateDetails?: (
    input: IpcRequest<'projects:updateDetails'>,
  ) => Promise<IpcResponse<'projects:updateDetails'>>;
} = {}) {
  const queryClient = createInfinityQueryClient();
  const projectsUpdateDetails = vi.fn(
    projectsUpdateDetailsOverride ??
      (async (input: IpcRequest<'projects:updateDetails'>) => ({
        ...(projectRef.current ?? project({ id: input.id })),
        ...input,
        updatedAt: '2026-05-18T08:00:00.000Z',
      })),
  );
  const projectsDelete = vi.fn(
    projectsDeleteOverride ?? (async (input: IpcRequest<'projects:delete'>) => ({ id: input.id })),
  );
  const projectsGet = vi.fn(async () => projectRef.current);

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        delete: projectsDelete,
        get: projectsGet,
        getConfiguration: vi.fn(async () => projectConfiguration()),
        updateDetails: projectsUpdateDetails,
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) => input,
        ),
      },
      models: {
        getProviderSelections: vi.fn(async (input: { readonly providerId: string }) => ({
          defaultChatModelId: null,
          defaultEmbeddingModelId: null,
          defaultRerankerModelId: null,
          providerId: input.providerId,
          selectedModels: [],
        })),
      },
      providers: {
        list: vi.fn().mockResolvedValue([]),
      },
    } satisfies Partial<ElectronBridge>,
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <ProjectSettingsOverlay onClose={vi.fn()} projectId="project-1" />
    </QueryClientProvider>,
  );

  return {
    ...view,
    projectRef,
    projectsDelete,
    projectsGet,
    projectsUpdateDetails,
    queryClient,
  };
}

describe('ProjectScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();
  });

  it('renders the project hub, metadata, scoped sessions, and top action buttons', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(window.infinity.projects.get).toHaveBeenCalledWith({ id: 'project-1' });
    expect(window.infinity.sessions.list).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(screen.getByText('Chat')).toBeInTheDocument();
    expect(screen.getByText('работа')).toBeInTheDocument();
    expect(screen.getByText('память')).toBeInTheDocument();
    expect(screen.getByText('ru')).toBeInTheDocument();
    expect(screen.getByText('Готов')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Создать сессию' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Настройки проекта' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Память проекта' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Поиск по проекту' })).not.toBeDisabled();
    expect(screen.getByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(screen.queryByText('Архивная сессия')).not.toBeInTheDocument();
  });

  it('opens project settings on the general tab', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();

    const button = screen.getByRole('button', { name: 'Настройки проекта' });

    expect(button).not.toBeDisabled();

    fireEvent.click(button);

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });

    expect(within(dialog).getByRole('tab', { name: 'Общее' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await within(dialog).findByRole('textbox', { name: 'Название проекта' })).toHaveValue(
      'Личный ассистент',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'NSFW' })).not.toBeChecked();
  });

  it('renames a project and updates the NSFW flag from the general tab', async () => {
    const { projectsUpdateDetails } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    const titleInput = await within(dialog).findByRole('textbox', { name: 'Название проекта' });

    fireEvent.change(titleInput, { target: { value: 'Переименованный проект' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'NSFW' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(projectsUpdateDetails).toHaveBeenCalledWith({
        id: 'project-1',
        nsfw: true,
        title: 'Переименованный проект',
      });
    });
    expect(window.infinity.projects.updateConfiguration).not.toHaveBeenCalled();
  });

  it('edits the project system prompt from project settings', async () => {
    renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Промпты' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Редактировать системный промпт' }));

    expect(screen.queryByRole('dialog', { name: 'Настройки проекта' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Системный промпт' })).toBeInTheDocument();

    const editor = await screen.findByRole('textbox', { name: 'Markdown системного промпта' });
    fireEvent.change(editor, { target: { value: '# Новый проектный промпт\nПроверяй факты.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));

    expect(await screen.findByRole('dialog', { name: 'Настройки проекта' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          prompts: {
            systemPrompt: '# Новый проектный промпт\nПроверяй факты.',
          },
        }),
      );
    });
  });

  it('refreshes the project hub after saving project configuration changes', async () => {
    const { sessionsList } = renderProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(sessionsList).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Память' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Факт' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          memory: expect.objectContaining({
            types: expect.not.arrayContaining(['fact']),
          }),
        }),
      );
    });
    await waitFor(() => {
      expect(sessionsList).toHaveBeenCalledTimes(2);
    });
  });

  it('archives an active project after confirmation and refreshes the hub', async () => {
    const { projectsUpdateDetails } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Архивировать проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Архивировать проект?' });

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      within(confirmDialog).getByText(
        'Проект исчезнет из обычного списка и будет доступен через фильтр архивных.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Архивировать' }));

    await waitFor(() => {
      expect(projectsUpdateDetails).toHaveBeenCalledWith({
        id: 'project-1',
        status: 'archived',
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Архивировать проект?' }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Архив')).toBeInTheDocument();
  });

  it('restores an archived project after confirmation and refreshes the hub', async () => {
    const { projectsUpdateDetails } = renderProjectRoute({
      projectValue: project({ status: 'archived' }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Восстановить проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Восстановить проект?' });

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Восстановить' }));

    await waitFor(() => {
      expect(projectsUpdateDetails).toHaveBeenCalledWith({
        id: 'project-1',
        status: 'active',
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Восстановить проект?' }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Готов')).toBeInTheDocument();
  });

  it('deletes a project after confirmation and navigates back to projects', async () => {
    const { projectsDelete, router } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Удалить проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Удалить проект?' });

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      within(confirmDialog).getByText(
        'Будут удалены сессии, сообщения, файлы, память и связанные данные проекта.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(projectsDelete).toHaveBeenCalledWith({ id: 'project-1' });
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects');
    });
  });

  it('keeps unsaved general draft edits when project details refetch', async () => {
    const projectRef = { current: project() };
    const { projectsGet, queryClient } = renderProjectSettingsOverlay({ projectRef });

    const titleInput = await screen.findByRole('textbox', { name: 'Название проекта' });

    fireEvent.change(titleInput, { target: { value: 'Черновое название' } });

    projectRef.current = project({
      title: 'Название с сервера',
      updatedAt: '2026-05-18T08:10:00.000Z',
    });

    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: ['project-settings', 'project-1', 'details'],
      });
    });

    await waitFor(() => {
      expect(projectsGet).toHaveBeenCalledTimes(2);
    });
    expect(titleInput).toHaveValue('Черновое название');
  });

  it('does not carry a failed archive error into a new delete confirmation', async () => {
    renderProjectSettingsOverlay({
      projectsUpdateDetails: async () => {
        throw new Error('archive failed');
      },
    });

    const settingsDialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });

    fireEvent.click(
      await within(settingsDialog).findByRole('button', { name: 'Архивировать проект' }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Архивировать',
      }),
    );

    const archiveDialog = await screen.findByRole('dialog', { name: 'Архивировать проект?' });

    expect(
      await within(archiveDialog).findByText('Не удалось сохранить настройки проекта.'),
    ).toBeInTheDocument();

    const cancelButtons = within(archiveDialog).getAllByRole('button', { name: 'Отмена' });
    const cancelButton = cancelButtons.at(-1);

    expect(cancelButton).toBeDefined();
    fireEvent.click(cancelButton as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Удалить проект' }));

    const deleteDialog = await screen.findByRole('dialog', { name: 'Удалить проект?' });

    expect(
      within(deleteDialog).queryByText('Не удалось сохранить настройки проекта.'),
    ).not.toBeInTheDocument();
  });

  it('opens project search and navigates to the result session with a message search param', async () => {
    const result = searchResult({
      message: searchMessage({
        id: 'message-found',
        sessionId: 'session-found',
      }),
    });
    const { messagesSearch, router } = renderProjectRoute({ searchResults: [result] });

    fireEvent.click(await screen.findByRole('button', { name: 'Поиск по проекту' }));

    expect(await screen.findByRole('dialog', { name: 'Поиск по сообщениям' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Область поиска' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'луна' },
    });

    await waitFor(() => {
      expect(messagesSearch).toHaveBeenCalledWith({
        projectId: 'project-1',
        query: 'луна',
        limit: 20,
        contextLimit: 2,
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: /Перейти к сообщению/i }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-found');
      expect(router.state.location.search).toEqual({ messageId: 'message-found' });
    });
  });

  it('opens project memory in project scope without session-only extraction', async () => {
    const { journalList, memoryListProjectMemory } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Память проекта' }));

    expect(
      await screen.findByRole('complementary', { name: 'Память проекта' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(memoryListProjectMemory).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: null,
      });
    });
    expect(journalList).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Кандидаты ищутся из конкретной сессии' }),
    ).toBeDisabled();
  });

  it('does not let a stale session refresh overwrite a newer project route', async () => {
    const staleProjectRefresh = deferred<Project | null>();
    const staleSessionRefresh = deferred<IpcResponse<'sessions:list'>>();
    const callsByProject = new Map<string, number>();
    const { router } = renderProjectRoute({
      projectsGet: async ({ id }) => {
        const callCount = callsByProject.get(id) ?? 0;

        callsByProject.set(id, callCount + 1);

        if (id === 'project-1' && callCount === 1) {
          return staleProjectRefresh.promise;
        }

        return project({
          id,
          title: id === 'project-2' ? 'Второй проект' : 'Личный ассистент',
        });
      },
      sessionsList: async ({ projectId }) => {
        const callCount = callsByProject.get(`sessions:${projectId}`) ?? 0;

        callsByProject.set(`sessions:${projectId}`, callCount + 1);

        if (projectId === 'project-1' && callCount === 1) {
          return staleSessionRefresh.promise;
        }

        return [session({ id: `${projectId}-session`, projectId })];
      },
    });

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Создать сессию' }));

    await waitFor(() => {
      expect(window.infinity.sessions.create).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Новая сессия',
      });
    });

    await act(async () => {
      await router.navigate({ to: '/projects/project-2' });
    });

    expect(await screen.findByRole('heading', { name: 'Второй проект' })).toBeInTheDocument();

    await act(async () => {
      staleProjectRefresh.resolve(project({ title: 'Старый проект' }));
      staleSessionRefresh.resolve([session({ title: 'Старая сессия' })]);
      await staleProjectRefresh.promise;
      await staleSessionRefresh.promise;
    });

    expect(screen.getByRole('heading', { name: 'Второй проект' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Старый проект' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects/project-2');
  });

  it('navigates to a session route when a session row is opened', async () => {
    const { router } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('link', { name: /Основная сессия/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
    });
  });

  it('shows archived sessions through the session status filter', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));

    expect(await screen.findByRole('link', { name: /Архивная сессия/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
  });

  it('shows all project sessions through the all session status filter', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Архивная сессия/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Все' }));

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Архивная сессия/ })).toBeInTheDocument();
  });

  it('shows an empty state when there are no sessions for the current filter', async () => {
    renderProjectRoute({ sessionsValue: [] });

    expect(await screen.findByText('Сессии проекта пока не найдены.')).toBeInTheDocument();
  });

  it('keeps project metadata visible when the project sessions fail to load', async () => {
    renderProjectRoute({
      sessionsList: async () => {
        throw new Error('sessions failed');
      },
    });

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(screen.getByText('Не удалось открыть сессии проекта.')).toBeInTheDocument();
    expect(screen.queryByText('Не удалось загрузить проект.')).not.toBeInTheDocument();
  });

  it('shows a load error when project data cannot be loaded', async () => {
    renderProjectRoute({ projectValue: null });

    expect(await screen.findByText('Не удалось загрузить проект.')).toBeInTheDocument();
  });

  it('creates a chat project session and navigates to its chat route', async () => {
    const { router, sessionsCreate, storyScenesCreate } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Создать сессию' }));

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Новая сессия',
      });
    });
    expect(storyScenesCreate).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-new');
    });
  });

  it('renders a full-screen template picker for unconfigured interactive-story projects', async () => {
    const { router, sessionsCreate, storyScenesCreate } = renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'template-pending',
          templateId: null,
          draftMarkdown: '',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Выбор шаблона истории' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Шаблоны историй' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Slice of life' })).toBeInTheDocument();
    expect(screen.getByText('Повседневная история с мягкой драмой')).toBeInTheDocument();
    expect(screen.queryByText('Story Hub')).not.toBeInTheDocument();
    expect(screen.queryByText('Черновик истории')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Создать сессию' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(storyScenesCreate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('selects a Story Hub template and unlocks the draft entry tile', async () => {
    const { projectsSelectStoryTemplate } = renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'template-pending',
          templateId: null,
          draftMarkdown: '',
        },
      }),
      sessionsValue: [],
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Slice of life' }));

    await waitFor(() => {
      expect(projectsSelectStoryTemplate).toHaveBeenCalledWith({
        projectId: 'project-1',
        templateId: 'slice-of-life',
      });
    });
    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть черновик' })).toBeInTheDocument();
    expect(screen.queryByText('Черновик пока пустой.')).not.toBeInTheDocument();
  });

  it('renders the configured Story Hub as a full canvas map with layer controls', async () => {
    renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима, Алину и дом бабушки.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Карта истории' })).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Слои карты истории' })).toBeInTheDocument();
    const hubSummary = screen.getByLabelText('Сводка Story Hub');

    expect(within(hubSummary).getByText('Slice of life')).toBeInTheDocument();
    expect(within(hubSummary).getByText('Персонажи')).toBeInTheDocument();
    expect(
      within(hubSummary).getByRole('button', { name: 'Открыть слой: Локации' }),
    ).toBeInTheDocument();
    expect(
      within(hubSummary).getByRole('button', { name: 'Открыть слой: Сцены' }),
    ).toBeInTheDocument();
    expect(
      within(hubSummary).getByRole('button', { name: 'Открыть слой: Память' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать слой персонажей' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Показать слой локаций' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Показать слой связей' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать слой сцен' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать слой памяти' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть черновик' })).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-characters')).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-locations')).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-scenes')).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-memory')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Максим' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Дом бабушки' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Черновик' })).toBeInTheDocument();
    expect(await screen.findByText('Брат и сестра')).toBeInTheDocument();
    expect(await screen.findByText('Связь с друзьями')).toBeInTheDocument();
    expect(await screen.findByText('База каникул')).toBeInTheDocument();
    expect(await screen.findByText('следующая сцена')).toBeInTheDocument();
    expect(screen.getByText('Markdown-канвас стартовой задумки.')).toBeInTheDocument();
  });

  it('opens layer-level tools from the Story Hub canvas toolbar', async () => {
    renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима, Алину и дом бабушки.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Инструменты активного слоя' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть AI слоя' }));

    const assistantSidebar = screen.getByRole('complementary', {
      name: 'Инструменты слоя',
    });

    expect(within(assistantSidebar).getByRole('heading', { name: 'Персонажи' })).toBeInTheDocument();
    expect(within(assistantSidebar).getByRole('tab', { name: 'AI' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));

    const toolsSidebar = screen.getByRole('complementary', {
      name: 'Инструменты слоя',
    });

    expect(within(toolsSidebar).getByRole('tab', { name: 'Тулы' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('focuses inactive Story Hub nodes by switching to their layer first', async () => {
    renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима, Алину и дом бабушки.',
        },
      }),
      sessionsValue: [],
    });

    const maximNode = await screen.findByRole('button', { name: 'Максим' });
    const grandmaHouseNode = screen.getByRole('button', { name: 'Дом бабушки' });

    expect(maximNode).toHaveAttribute('data-active-layer', 'true');
    expect(grandmaHouseNode).toHaveAttribute('data-active-layer', 'false');

    fireEvent.click(grandmaHouseNode);

    expect(screen.getByRole('button', { name: 'Показать слой локаций' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Дом бабушки' })).toHaveAttribute(
      'data-active-layer',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Максим' })).toHaveAttribute(
      'data-active-layer',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Деревня' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Быстрый просмотр ноды' })).not.toBeInTheDocument();
  });

  it('opens and closes a quick node sidebar from the Story Hub canvas', async () => {
    renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима, Алину и дом бабушки.',
        },
      }),
      sessionsValue: [],
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Максим' }));

    const inspector = screen.getByRole('complementary', { name: 'Быстрый просмотр ноды' });

    expect(within(inspector).getByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: 'Сводка' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(inspector).getByRole('tab', { name: 'AI' })).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: 'Тулы' })).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: 'Открыть экран персонажа' })).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: 'Спросить AI по этой ноде' })).toBeInTheDocument();

    fireEvent.click(within(inspector).getByRole('button', { name: 'Закрыть быстрый просмотр' }));

    expect(screen.queryByRole('complementary', { name: 'Быстрый просмотр ноды' })).not.toBeInTheDocument();
  });

  it('opens the story draft screen from the hub without showing draft text inline', async () => {
    const { router } = renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Тайный черновик виден только в редакторе.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.queryByText('Тайный черновик виден только в редакторе.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть черновик' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/draft');
    });
    expect(screen.queryByRole('dialog', { name: 'Черновик истории' })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Markdown' })).not.toBeInTheDocument();
    expect(screen.queryByText('Markdown черновика')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Markdown черновика' })).toHaveValue(
      'Тайный черновик виден только в редакторе.',
    );
  });

  it('saves the story draft from its own screen', async () => {
    const { projectsUpdateStoryDraft } = renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Старый черновик.',
        },
      }),
      sessionsValue: [],
    });

    const editor = await screen.findByRole('textbox', { name: 'Markdown черновика' });

    fireEvent.change(editor, { target: { value: 'Новый черновик с первой сценой.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));

    await waitFor(() => {
      expect(projectsUpdateStoryDraft).toHaveBeenCalledWith({
        projectId: 'project-1',
        draftMarkdown: 'Новый черновик с первой сценой.',
      });
    });
    const savedStatus = await screen.findByText('Сохранено');
    const editorPanel = screen.getByRole('textbox', { name: 'Markdown черновика' }).closest('main');

    expect(savedStatus).toBeInTheDocument();
    expect(editorPanel).not.toContainElement(savedStatus);
  });

  it('creates a persistent draft assistant session and sends assistant messages', async () => {
    const {
      chatRuntimeSendMessage,
      messagesListPage,
      projectAiChatsGetSettings,
      sessionsCreate,
      sessionsUpdate,
    } = renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Тихий город\n\nАнна слышит шаги на лестнице.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-side-drawer-open', 'false');
    expect(screen.queryByRole('complementary', { name: 'AI ассистент' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    expect(await screen.findByRole('complementary', { name: 'AI ассистент' })).toBeInTheDocument();
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-side-drawer-open', 'true');

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          title: 'Ассистент черновика',
          settings: expect.objectContaining({
            storyDraftAssistant: expect.objectContaining({
              kind: 'draft-assistant',
              version: 1,
            }),
          }),
        }),
      );
    });
    expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
      projectId: 'project-1',
      chatKey: 'story-draft',
    });
    await waitFor(() => {
      expect(messagesListPage).toHaveBeenCalledWith({
        sessionId: 'session-new',
        limit: 50,
      });
    });

    fireEvent.change(screen.getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Помоги усилить завязку' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Активный режим: ОБСУЖДЕНИЕ'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Не вызывай draft.propose_patch'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Анна слышит шаги на лестнице.'),
        },
      },
    });
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-new',
      content: 'Помоги усилить завязку',
      runtimeSettings: {
        providerId: 'provider-local',
        chatModelId: 'model-chat',
        temperature: 0.7,
        topP: 1,
      },
    });
    expect(await screen.findByText('Ассистент предложил усилить завязку.')).toBeInTheDocument();
  });

  it('shows a pending indicator while the draft assistant request is running', async () => {
    const pendingSend = deferred<IpcResponse<'chatRuntime:sendMessage'>>();

    renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Тихий город',
        },
      }),
      sessionsValue: [],
      chatRuntimeSendMessage: async () => pendingSend.promise,
    });

    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Подумай над завязкой' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    expect(await within(drawer).findByText('Ассистент думает...')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Отправить' })).toBeDisabled();

    pendingSend.resolve({
      assistantMessage: message({
        content: 'Готово, можно усилить конфликт.',
        id: 'assistant-message',
        orderIndex: 1,
        role: 'assistant',
        sessionId: 'session-new',
      }),
      runId: 'run-1',
      userMessage: message({
        content: 'Подумай над завязкой',
        id: 'user-message',
        orderIndex: 0,
        role: 'user',
        sessionId: 'session-new',
      }),
    });

    expect(await within(drawer).findByText('Готово, можно усилить конфликт.')).toBeInTheDocument();
    expect(within(drawer).queryByText('Ассистент думает...')).not.toBeInTheDocument();
  });

  it('regenerates the latest draft assistant answer with the current runtime settings', async () => {
    const draftAssistantSession = session({
      id: 'draft-assistant-session',
      projectId: 'project-1',
      settings: {
        storyDraftAssistant: {
          kind: 'draft-assistant',
          version: 1,
        },
      },
      title: 'Ассистент черновика',
    });
    const userMessage = message({
      content: 'Посмотри черновик.',
      id: 'user-message',
      orderIndex: 0,
      role: 'user',
      sessionId: 'draft-assistant-session',
    });
    const assistantMessage = message({
      content: 'Старый ответ ассистента.',
      id: 'assistant-old',
      orderIndex: 1,
      role: 'assistant',
      sessionId: 'draft-assistant-session',
    });
    const { chatRuntimeRegenerateAssistantMessage, sessionsUpdate } = renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Тихий город',
        },
      }),
      sessionsValue: [draftAssistantSession],
      messagesListPage: async () => ({
        messages: [userMessage, assistantMessage],
        pageInfo: {
          hasMoreAfter: false,
          hasMoreBefore: false,
          newestOrderIndex: 1,
          oldestOrderIndex: 0,
        },
      }),
      chatRuntimeRegenerateAssistantMessage: async (input) => ({
        assistantMessage: message({
          content: 'Новый ответ ассистента.',
          id: 'assistant-new',
          orderIndex: 1,
          role: 'assistant',
          sessionId: input.sessionId,
        }),
        runId: 'run-regenerated',
        userMessage,
      }),
    });

    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    expect(await within(drawer).findByText('Старый ответ ассистента.')).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Перегенерировать ответ' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'draft-assistant-session',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Активный режим: ОБСУЖДЕНИЕ'),
          },
        },
      });
    });
    expect(chatRuntimeRegenerateAssistantMessage).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'draft-assistant-session',
      assistantMessageId: 'assistant-old',
      instructions: '',
      runtimeSettings: {
        providerId: 'provider-local',
        chatModelId: 'model-chat',
        temperature: 0.7,
        topP: 1,
      },
    });
    expect(await within(drawer).findByText('Новый ответ ассистента.')).toBeInTheDocument();
    expect(within(drawer).queryByText('Старый ответ ассистента.')).not.toBeInTheDocument();
  });

  it('clears the draft assistant chat by recreating the assistant session', async () => {
    const draftAssistantSession = session({
      id: 'draft-assistant-session',
      projectId: 'project-1',
      settings: {
        storyDraftAssistant: {
          kind: 'draft-assistant',
          version: 1,
        },
      },
      title: 'Ассистент черновика',
    });
    const { sessionsCreate, sessionsDelete } = renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Тихий город',
        },
      }),
      sessionsValue: [draftAssistantSession],
      messagesListPage: async () => ({
        messages: [
          message({
            content: 'История до очистки.',
            id: 'assistant-old',
            orderIndex: 0,
            role: 'assistant',
            sessionId: 'draft-assistant-session',
          }),
        ],
        pageInfo: {
          hasMoreAfter: false,
          hasMoreBefore: false,
          newestOrderIndex: 0,
          oldestOrderIndex: 0,
        },
      }),
    });

    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    expect(await within(drawer).findByText('История до очистки.')).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Очистить чат ассистента' }));
    expect(within(drawer).getByText('Очистить историю ассистента?')).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Очистить' }));

    await waitFor(() => {
      expect(sessionsDelete).toHaveBeenCalledWith({ id: 'draft-assistant-session' });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'Ассистент черновика',
      }),
    );
    expect(within(drawer).queryByText('История до очистки.')).not.toBeInTheDocument();
    expect(within(drawer).getByText('История диалога пуста.')).toBeInTheDocument();
  });

  it('turns draft assistant tool proposals into canvas diffs that can be accepted', async () => {
    const originalDraft = 'Староста хранит тайны.';
    const revisedDraft = 'Староста хранит древние тайны.';
    const { chatRuntimeSendMessage, sessionsUpdate } = renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: originalDraft,
        },
      }),
      sessionsValue: [],
      chatRuntimeSendMessage: async (input) => ({
        assistantMessage: message({
          content: JSON.stringify({
            tool: 'draft.propose_patch',
            arguments: {
              summary: 'Уточнил роль Старосты.',
              revisedMarkdown: revisedDraft,
            },
          }),
          id: 'assistant-tool-message',
          orderIndex: 1,
          role: 'assistant',
          sessionId: input.sessionId,
        }),
        runId: 'run-1',
        userMessage: message({
          content: input.content,
          id: 'user-message',
          role: 'user',
          sessionId: input.sessionId,
        }),
      }),
    });

    expect(await screen.findByRole('textbox', { name: 'Markdown черновика' })).toHaveValue(
      originalDraft,
    );
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    fireEvent.click(within(drawer).getByRole('tab', { name: 'Править' }));
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Добавь Старосте древние тайны' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Активный режим: ПРАВКА'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('draft.propose_patch'),
        },
      },
    });
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Добавь Старосте древние тайны',
      }),
    );

    const diff = await screen.findByRole('region', { name: 'Предложенные правки черновика' });

    expect(within(diff).getByText('Уточнил роль Старосты.')).toBeInTheDocument();
    expect(within(diff).getByText(`- ${originalDraft}`)).toBeInTheDocument();
    expect(within(diff).getByText(`+ ${revisedDraft}`)).toBeInTheDocument();
    expect(within(drawer).getByText('Предложены правки в канвасе.')).toBeInTheDocument();
    expect(within(drawer).queryByText(revisedDraft)).not.toBeInTheDocument();

    fireEvent.click(within(diff).getByRole('button', { name: 'Принять правку' }));

    expect(await screen.findByRole('textbox', { name: 'Markdown черновика' })).toHaveValue(
      revisedDraft,
    );
    expect(
      screen.queryByRole('region', { name: 'Предложенные правки черновика' }),
    ).not.toBeInTheDocument();
  });

  it('persists draft assistant provider, model, and sampling settings per project chat', async () => {
    const { projectAiChatsUpdateSettings } = renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Тихий город',
        },
      }),
      projectAiChatSettingsValue: projectAiChatSettings({
        chatModelId: 'model-chat',
        providerId: 'provider-local',
        temperature: 0.7,
        topP: 1,
      }),
      providerModelsValue: [
        providerModel({ id: 'model-chat', displayName: 'Local Chat' }),
        providerModel({ id: 'model-fast', displayName: 'Fast Draft' }),
      ],
      providersValue: [provider()],
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    fireEvent.change(within(drawer).getByLabelText('Модель'), {
      target: { value: 'model-fast' },
    });
    fireEvent.change(within(drawer).getByLabelText('Температура'), {
      target: { value: '0.35' },
    });
    fireEvent.change(within(drawer).getByLabelText('Top P'), {
      target: { value: '0.82' },
    });

    await waitFor(() => {
      expect(projectAiChatsUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          chatKey: 'story-draft',
          providerId: 'provider-local',
          chatModelId: 'model-fast',
          temperature: 0.35,
          topP: 0.82,
        }),
      );
    });
  });

  it('does not create a generic session for a roleplay project', async () => {
    const { router, sessionsCreate, storyScenesCreate } = renderProjectRoute({
      projectValue: project({ type: 'roleplay' }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Создать сессию' }));

    expect(await screen.findByText('Не удалось обновить сессию.')).toBeInTheDocument();
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(storyScenesCreate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('renames a session through the shared modal flow and refreshes the row', async () => {
    const { sessionsUpdate } = renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать сессию: Основная сессия' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название сессии' }), {
      target: { value: 'Новая тема' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сессию' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-1',
        title: 'Новая тема',
      });
    });
    expect(await screen.findByRole('link', { name: /Новая тема/ })).toBeInTheDocument();
    expect(screen.queryByText('Основная сессия')).not.toBeInTheDocument();
  });

  it('keeps rename failures inside the active modal', async () => {
    renderProjectRoute({
      sessionsUpdate: async () => {
        throw new Error('rename failed');
      },
    });

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать сессию: Основная сессия' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название сессии' }), {
      target: { value: 'Новая тема' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сессию' }));

    const dialog = await screen.findByRole('dialog', { name: 'Переименовать сессию' });

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Не удалось обновить сессию.');
    expect(screen.queryByText('Новая тема')).not.toBeInTheDocument();
  });

  it('archives a session, hides it from active sessions, then restores it from archived sessions', async () => {
    const { sessionsUpdate } = renderProjectRoute({
      sessionsValue: [session()],
    });

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Архивировать сессию: Основная сессия' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-1',
        status: 'archived',
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));

    const archivedRow = await screen.findByRole('link', { name: /Основная сессия/ });
    expect(within(archivedRow).getByText('Архив')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Восстановить сессию: Основная сессия' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-1',
        status: 'active',
      });
    });
  });

  it('deletes a session after confirmation and stays on the project hub', async () => {
    const { router, sessionsDelete } = renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сессию: Основная сессия' }));

    expect(await screen.findByRole('dialog', { name: 'Удалить сессию?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(sessionsDelete).toHaveBeenCalledWith({ id: 'session-1' });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
  });

  it('keeps delete failures inside the confirmation dialog', async () => {
    renderProjectRoute({
      sessionsDelete: async () => {
        throw new Error('delete failed');
      },
    });

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сессию: Основная сессия' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить' }));

    const dialog = await screen.findByRole('dialog', { name: 'Удалить сессию?' });

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Не удалось обновить сессию.');
    expect(screen.getByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
  });

  it('does not reference a missing project title from loading and error states', async () => {
    const loadingProject = deferred<Project | null>();
    const loadingSessions = deferred<IpcResponse<'sessions:list'>>();
    const view = renderProjectRoute({
      projectsGet: async () => loadingProject.promise,
      sessionsList: async () => loadingSessions.promise,
    });

    const loadingSection = (await screen.findByText('Загружаем проект...')).closest('section');

    expect(loadingSection).not.toHaveAttribute('aria-labelledby', 'project-title');
    view.unmount();

    renderProjectRoute({ projectValue: null });

    await screen.findByText('Не удалось загрузить проект.');

    const errorSection = screen.getByText('Не удалось загрузить проект.').closest('section');

    expect(errorSection).not.toHaveAttribute('aria-labelledby', 'project-title');
  });
});
