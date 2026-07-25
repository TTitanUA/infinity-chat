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
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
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
      const observedSize = {
        blockSize: 820,
        inlineSize: 1280,
      } satisfies ResizeObserverSize;

      this.#callback(
        [
          {
            borderBoxSize: [observedSize],
            contentBoxSize: [observedSize],
            contentRect,
            devicePixelContentBoxSize: [observedSize],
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

function storyCodexEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    attributes: {},
    createdAt: '2026-05-18T07:50:00.000Z',
    id: 'character-maxim',
    kindId: 'character',
    label: 'Максим',
    projectId: 'project-1',
    refSlug: 'CH_MAKSIM_1',
    status: 'active',
    summary: '12 лет, прячет обиду за иронией.',
    updatedAt: '2026-05-18T07:50:00.000Z',
    ...overrides,
  };
}

function storyCodexRelation(overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation {
  return {
    attributes: {},
    createdAt: '2026-05-18T07:52:00.000Z',
    id: 'relation-1',
    projectId: 'project-1',
    relationType: 'связь',
    reachJson: { all: true, holders: [] },
    sourceEntityId: 'character-maxim',
    status: 'active',
    targetEntityId: 'location-house',
    updatedAt: '2026-05-18T07:52:00.000Z',
    ...overrides,
  };
}

function storyProfileField(overrides: Partial<StoryProfileField> = {}): StoryProfileField {
  return {
    createdAt: '2026-05-18T07:55:00.000Z',
    description: 'Поле профиля персонажа.',
    fieldType: 'tag_list',
    genderScope: 'all',
    id: 'field-appearance',
    includeInContext: true,
    isEnabled: true,
    isRequired: false,
    isSystem: false,
    key: 'appearance',
    kindId: 'character',
    label: 'Внешность',
    projectId: 'project-1',
    promptHint: '',
    settings: {},
    sortOrder: 100,
    storagePath: 'attributes.appearance',
    updatedAt: '2026-05-18T07:55:00.000Z',
    valueFormat: 'sd_visual_tags',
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

async function renderProjectRoute({
  initialEntries = ['/projects/project-1'],
  hubView = 'map',
  projectConfigurationValue = projectConfiguration(),
  projectValue = project(),
  projectsDelete: projectsDeleteOverride,
  projectsGet,
  projectsSelectStoryTemplate: projectsSelectStoryTemplateOverride,
  projectsUpdateStoryDraft: projectsUpdateStoryDraftOverride,
  projectsUpdateStoryParameters: projectsUpdateStoryParametersOverride,
  projectsUpdateStoryCanvasLayout: projectsUpdateStoryCanvasLayoutOverride,
  projectsUpdateDetails: projectsUpdateDetailsOverride,
  messagesListPage: messagesListPageOverride,
  projectAiChatSettingsValue = projectAiChatSettings(),
  projectAiChatsGetSettings: projectAiChatsGetSettingsOverride,
  projectAiChatsUpdateSettings: projectAiChatsUpdateSettingsOverride,
  projectAiChatsListSettings: projectAiChatsListSettingsOverride,
  projectAiChatsDeleteSettings: projectAiChatsDeleteSettingsOverride,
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
  storyCodexEntitiesValue = [],
  storyProfileFieldsValue = [
    storyProfileField({
      id: 'field-label',
      key: 'label',
      label: 'Метка',
      storagePath: 'entity.label',
      isSystem: true,
      sortOrder: 10,
    }),
    storyProfileField({
      id: 'field-name',
      key: 'name',
      label: 'Имя',
      storagePath: 'attributes.name',
      isSystem: true,
      sortOrder: 20,
      valueFormat: 'free_text',
      fieldType: 'short_text',
    }),
    storyProfileField({
      id: 'field-age',
      key: 'age',
      label: 'Возраст',
      storagePath: 'attributes.age',
      isSystem: true,
      sortOrder: 30,
      valueFormat: 'free_text',
      fieldType: 'short_text',
    }),
    storyProfileField({
      id: 'field-gender',
      key: 'gender',
      label: 'Пол',
      storagePath: 'attributes.gender',
      isSystem: true,
      sortOrder: 40,
      valueFormat: 'enum_one',
      fieldType: 'select',
    }),
    storyProfileField(),
    storyProfileField({
      id: 'field-clothing',
      key: 'clothing',
      label: 'Одежда',
      storagePath: 'attributes.clothing',
      sortOrder: 110,
    }),
    storyProfileField({
      id: 'field-personality',
      key: 'personality',
      label: 'Характер',
      storagePath: 'attributes.personality',
      sortOrder: 120,
      valueFormat: 'compact_tags',
    }),
    storyProfileField({
      id: 'field-manners',
      key: 'manners',
      label: 'Манеры',
      storagePath: 'attributes.manners',
      sortOrder: 130,
      valueFormat: 'compact_tags',
    }),
    storyProfileField({
      id: 'field-role',
      key: 'role',
      label: 'Роль',
      storagePath: 'attributes.role',
      sortOrder: 140,
      valueFormat: 'compact_tags',
    }),
    storyProfileField({
      id: 'field-goals',
      key: 'goals',
      label: 'Цели',
      storagePath: 'attributes.goals',
      sortOrder: 150,
      valueFormat: 'compact_tags',
    }),
    storyProfileField({
      id: 'field-fears',
      key: 'fears',
      label: 'Страхи',
      storagePath: 'attributes.fears',
      sortOrder: 160,
      valueFormat: 'compact_tags',
    }),
    storyProfileField({
      id: 'field-extras',
      key: 'extras',
      label: 'Заметки',
      storagePath: 'attributes.extras',
      sortOrder: 180,
      valueFormat: 'free_text',
      fieldType: 'short_text',
    }),
  ],
  storyCodexRelationsValue = [],
  storyCodexArchiveEntity: storyCodexArchiveEntityOverride,
  storyCodexArchiveRelation: storyCodexArchiveRelationOverride,
  storyCodexCreateEntity: storyCodexCreateEntityOverride,
  storyCodexCreateProfileField: storyCodexCreateProfileFieldOverride,
  storyCodexCreateRelation: storyCodexCreateRelationOverride,
  storyCodexListEntities: storyCodexListEntitiesOverride,
  storyCodexListProfileFields: storyCodexListProfileFieldsOverride,
  storyCodexListRelations: storyCodexListRelationsOverride,
  storyCodexUpdateEntity: storyCodexUpdateEntityOverride,
  storyCodexUpdateProfileField: storyCodexUpdateProfileFieldOverride,
  storyCodexUpdateRelation: storyCodexUpdateRelationOverride,
}: {
  readonly initialEntries?: readonly string[];
  // Ф5-снос hubView: карта — отдельный роут /story/map (не режим внутри StoryProjectHub), поэтому
  // «клик по Карта» теперь настоящая навигация роутера. По умолчанию хелпер эмулирует этот клик
  // сразу после рендера (если кнопка есть), чтобы большинству канвасных сценариев не пришлось
  // переписывать каждый it на initialEntries. Передай 'dashboard', чтобы явно остаться на
  // дашборде (для тестов самого дашборда/черновика/параметров) — тогда клика не будет.
  readonly hubView?: 'dashboard' | 'map';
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
  readonly projectsUpdateStoryParameters?: (
    input: IpcRequest<'projects:updateStoryParameters'>,
  ) => Promise<IpcResponse<'projects:updateStoryParameters'>>;
  readonly projectsUpdateStoryCanvasLayout?: (
    input: IpcRequest<'projects:updateStoryCanvasLayout'>,
  ) => Promise<IpcResponse<'projects:updateStoryCanvasLayout'>>;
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
  readonly projectAiChatsListSettings?: (
    input: IpcRequest<'projectAiChats:listSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:listSettings'>>;
  readonly projectAiChatsDeleteSettings?: (
    input: IpcRequest<'projectAiChats:deleteSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:deleteSettings'>>;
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
  readonly storyCodexEntitiesValue?: readonly StoryCodexEntity[];
  readonly storyProfileFieldsValue?: readonly StoryProfileField[];
  readonly storyCodexRelationsValue?: readonly StoryCodexRelation[];
  readonly storyCodexArchiveEntity?: (
    input: IpcRequest<'storyCodex:archiveEntity'>,
  ) => Promise<IpcResponse<'storyCodex:archiveEntity'>>;
  readonly storyCodexArchiveRelation?: (
    input: IpcRequest<'storyCodex:archiveRelation'>,
  ) => Promise<IpcResponse<'storyCodex:archiveRelation'>>;
  readonly storyCodexCreateEntity?: (
    input: IpcRequest<'storyCodex:createEntity'>,
  ) => Promise<IpcResponse<'storyCodex:createEntity'>>;
  readonly storyCodexCreateProfileField?: (
    input: IpcRequest<'storyCodex:createProfileField'>,
  ) => Promise<IpcResponse<'storyCodex:createProfileField'>>;
  readonly storyCodexCreateRelation?: (
    input: IpcRequest<'storyCodex:createRelation'>,
  ) => Promise<IpcResponse<'storyCodex:createRelation'>>;
  readonly storyCodexListEntities?: (
    input: IpcRequest<'storyCodex:listEntities'>,
  ) => Promise<IpcResponse<'storyCodex:listEntities'>>;
  readonly storyCodexListProfileFields?: (
    input: IpcRequest<'storyCodex:listProfileFields'>,
  ) => Promise<IpcResponse<'storyCodex:listProfileFields'>>;
  readonly storyCodexListRelations?: (
    input: IpcRequest<'storyCodex:listRelations'>,
  ) => Promise<IpcResponse<'storyCodex:listRelations'>>;
  readonly storyCodexUpdateEntity?: (
    input: IpcRequest<'storyCodex:updateEntity'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntity'>>;
  readonly storyCodexUpdateProfileField?: (
    input: IpcRequest<'storyCodex:updateProfileField'>,
  ) => Promise<IpcResponse<'storyCodex:updateProfileField'>>;
  readonly storyCodexUpdateRelation?: (
    input: IpcRequest<'storyCodex:updateRelation'>,
  ) => Promise<IpcResponse<'storyCodex:updateRelation'>>;
} = {}) {
  let currentProject = projectValue;
  let currentProjectAiChatSettings = projectAiChatSettingsValue;
  let currentStoryEntities = [...storyCodexEntitiesValue];
  let currentStoryProfileFields = [...storyProfileFieldsValue];
  let currentStoryRelations = [...storyCodexRelationsValue];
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
  const projectsUpdateStoryParameters = vi.fn(
    projectsUpdateStoryParametersOverride ??
      (async (input: IpcRequest<'projects:updateStoryParameters'>) => {
        const storySetup = currentProject?.storySetup ?? {
          draftMarkdown: '',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        };
        const updated = {
          ...(currentProject ?? project({ id: input.projectId, type: 'interactive-story' })),
          storySetup: {
            ...storySetup,
            parameters: input.parameters,
          },
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Project;

        currentProject = updated;

        return updated;
      }),
  );
  const projectsUpdateStoryCanvasLayout = vi.fn(
    projectsUpdateStoryCanvasLayoutOverride ??
      (async (input: IpcRequest<'projects:updateStoryCanvasLayout'>) => {
        const storySetup = currentProject?.storySetup ?? {
          draftMarkdown: '',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        };
        const updated = {
          ...(currentProject ?? project({ id: input.projectId, type: 'interactive-story' })),
          storySetup: {
            ...storySetup,
            canvasLayout: input.canvasLayout,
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
  const projectAiChatsListSettings = vi.fn(projectAiChatsListSettingsOverride ?? (async () => []));
  const projectAiChatsDeleteSettings = vi.fn(
    projectAiChatsDeleteSettingsOverride ?? (async () => ({ deleted: true })),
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
  const storyCodexListEntities = vi.fn(
    storyCodexListEntitiesOverride ??
      (async (input: IpcRequest<'storyCodex:listEntities'>) =>
        currentStoryEntities.filter((entity) => {
          const kindMatches = input.kindId === undefined || entity.kindId === input.kindId;
          const statusMatches = input.includeArchived === true || entity.status === 'active';

          return kindMatches && statusMatches;
        })),
  );
  const storyCodexListProfileFields = vi.fn(
    storyCodexListProfileFieldsOverride ??
      (async (input: IpcRequest<'storyCodex:listProfileFields'>) =>
        currentStoryProfileFields.filter((field) => {
          const kindMatches = field.kindId === input.kindId;
          const enabledMatches = input.includeDisabled === true || field.isEnabled;

          return kindMatches && enabledMatches;
        })),
  );
  const storyCodexCreateProfileField = vi.fn(
    storyCodexCreateProfileFieldOverride ??
      (async (input: IpcRequest<'storyCodex:createProfileField'>) => {
        const nextSortOrder =
          Math.max(
            0,
            ...currentStoryProfileFields
              .filter((field) => field.kindId === input.kindId)
              .map((field) => field.sortOrder),
          ) + 10;
        const created = storyProfileField({
          description: input.description ?? '',
          fieldType: input.fieldType ?? 'tag_list',
          id: `field-${input.key}`,
          includeInContext: input.includeInContext ?? true,
          isEnabled: input.isEnabled ?? true,
          isRequired: input.isRequired ?? false,
          isSystem: false,
          key: input.key,
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          promptHint: input.promptHint ?? '',
          settings: input.settings ?? {},
          sortOrder: input.sortOrder ?? nextSortOrder,
          storagePath: `attributes.${input.key}`,
          valueFormat: input.valueFormat ?? 'compact_tags',
        });

        currentStoryProfileFields = [created, ...currentStoryProfileFields];

        return created;
      }),
  );
  const storyCodexUpdateProfileField = vi.fn(
    storyCodexUpdateProfileFieldOverride ??
      (async (input: IpcRequest<'storyCodex:updateProfileField'>) => {
        const current =
          currentStoryProfileFields.find((field) => field.id === input.fieldId) ??
          storyProfileField({ id: input.fieldId, projectId: input.projectId });
        const updated = {
          ...current,
          ...('label' in input && input.label !== undefined ? { label: input.label } : {}),
          ...('description' in input && input.description !== undefined
            ? { description: input.description }
            : {}),
          ...('fieldType' in input && input.fieldType !== undefined
            ? { fieldType: input.fieldType }
            : {}),
          ...('isEnabled' in input && input.isEnabled !== undefined
            ? { isEnabled: input.isEnabled }
            : {}),
          ...('isRequired' in input && input.isRequired !== undefined
            ? { isRequired: input.isRequired }
            : {}),
          ...('includeInContext' in input && input.includeInContext !== undefined
            ? { includeInContext: input.includeInContext }
            : {}),
          ...('sortOrder' in input && input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...('promptHint' in input && input.promptHint !== undefined
            ? { promptHint: input.promptHint }
            : {}),
          ...('settings' in input && input.settings !== undefined
            ? { settings: input.settings }
            : {}),
          ...('valueFormat' in input && input.valueFormat !== undefined
            ? { valueFormat: input.valueFormat }
            : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies StoryProfileField;

        currentStoryProfileFields = currentStoryProfileFields.some(
          (field) => field.id === input.fieldId,
        )
          ? currentStoryProfileFields.map((field) => (field.id === input.fieldId ? updated : field))
          : [updated, ...currentStoryProfileFields];

        return updated;
      }),
  );
  const storyCodexCreateEntity = vi.fn(
    storyCodexCreateEntityOverride ??
      (async (input: IpcRequest<'storyCodex:createEntity'>) => {
        const created = storyCodexEntity({
          attributes: input.attributes ?? {},
          id: 'character-created',
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          summary: input.summary ?? '',
        });

        currentStoryEntities = [created, ...currentStoryEntities];

        return created;
      }),
  );
  const storyCodexArchiveEntity = vi.fn(
    storyCodexArchiveEntityOverride ??
      (async (input: IpcRequest<'storyCodex:archiveEntity'>) => {
        const current =
          currentStoryEntities.find((entity) => entity.id === input.id) ??
          storyCodexEntity({ id: input.id, projectId: input.projectId });
        const archived = {
          ...current,
          status: 'archived',
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies StoryCodexEntity;

        currentStoryEntities = currentStoryEntities.some((entity) => entity.id === input.id)
          ? currentStoryEntities.map((entity) => (entity.id === input.id ? archived : entity))
          : [archived, ...currentStoryEntities];

        return archived;
      }),
  );
  const storyCodexCreateRelation = vi.fn(
    storyCodexCreateRelationOverride ??
      (async (input: IpcRequest<'storyCodex:createRelation'>) => {
        const created = storyCodexRelation({
          attributes: input.attributes ?? {},
          id: `relation-${currentStoryRelations.length + 1}`,
          projectId: input.projectId,
          reachJson: input.reachJson ?? { all: true, holders: [] },
          relationType: input.relationType,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
        });

        currentStoryRelations = [created, ...currentStoryRelations];

        return created;
      }),
  );
  const storyCodexUpdateRelation = vi.fn(
    storyCodexUpdateRelationOverride ??
      (async (input: IpcRequest<'storyCodex:updateRelation'>) => {
        const current =
          currentStoryRelations.find((relation) => relation.id === input.id) ??
          storyCodexRelation({ id: input.id, projectId: input.projectId });
        const updated = {
          ...current,
          ...('attributes' in input && input.attributes !== undefined
            ? { attributes: input.attributes }
            : {}),
          ...('relationType' in input && input.relationType !== undefined
            ? { relationType: input.relationType }
            : {}),
          ...('status' in input && input.status !== undefined ? { status: input.status } : {}),
          ...('reachJson' in input && input.reachJson !== undefined
            ? { reachJson: input.reachJson }
            : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies StoryCodexRelation;

        currentStoryRelations = currentStoryRelations.some((relation) => relation.id === input.id)
          ? currentStoryRelations.map((relation) => (relation.id === input.id ? updated : relation))
          : [updated, ...currentStoryRelations];

        return updated;
      }),
  );
  const storyCodexArchiveRelation = vi.fn(
    storyCodexArchiveRelationOverride ??
      (async (input: IpcRequest<'storyCodex:archiveRelation'>) => {
        const current =
          currentStoryRelations.find((relation) => relation.id === input.id) ??
          storyCodexRelation({ id: input.id, projectId: input.projectId });
        const archived = {
          ...current,
          status: 'archived',
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies StoryCodexRelation;

        currentStoryRelations = currentStoryRelations.map((relation) =>
          relation.id === input.id ? archived : relation,
        );

        return archived;
      }),
  );
  const storyCodexUpdateEntity = vi.fn(
    storyCodexUpdateEntityOverride ??
      (async (input: IpcRequest<'storyCodex:updateEntity'>) => {
        const current =
          currentStoryEntities.find((entity) => entity.id === input.id) ??
          storyCodexEntity({ id: input.id, projectId: input.projectId });
        const updated = {
          ...current,
          ...('attributes' in input && input.attributes !== undefined
            ? { attributes: input.attributes }
            : {}),
          ...('label' in input && input.label !== undefined ? { label: input.label } : {}),
          ...('status' in input && input.status !== undefined ? { status: input.status } : {}),
          ...('summary' in input && input.summary !== undefined ? { summary: input.summary } : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies StoryCodexEntity;

        currentStoryEntities = currentStoryEntities.some((entity) => entity.id === input.id)
          ? currentStoryEntities.map((entity) => (entity.id === input.id ? updated : entity))
          : [updated, ...currentStoryEntities];

        return updated;
      }),
  );
  const storyCodexListRelations = vi.fn(
    storyCodexListRelationsOverride ??
      (async (input: IpcRequest<'storyCodex:listRelations'>) =>
        currentStoryRelations.filter(
          (relation) => input.includeArchived === true || relation.status === 'active',
        )),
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
      // Ф8: экран черновика подписывается на события соавтора (автоподтяжка draft.patch);
      // остальные методы домена тесты экрана не дёргают, пока панель закрыта.
      copilot: {
        onStreamEvent: vi.fn().mockReturnValue(vi.fn()),
      },
      projectAiChats: {
        getSettings: projectAiChatsGetSettings,
        updateSettings: projectAiChatsUpdateSettings,
        listSettings: projectAiChatsListSettings,
        deleteSettings: projectAiChatsDeleteSettings,
      },
      projects: {
        delete: projectsDelete,
        get: projectsGetMock,
        getConfiguration: vi.fn(async () => projectConfigurationValue),
        list: vi.fn().mockResolvedValue(currentProject ? [currentProject] : []),
        selectStoryTemplate: projectsSelectStoryTemplate,
        updateDetails: projectsUpdateDetails,
        updateStoryCanvasLayout: projectsUpdateStoryCanvasLayout,
        updateStoryDraft: projectsUpdateStoryDraft,
        updateStoryParameters: projectsUpdateStoryParameters,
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
        resetGenerated: vi.fn(),
        updatePreparation: vi.fn(),
        confirmPreparation: vi.fn(),
      },
      storyCodex: {
        archiveEntity: storyCodexArchiveEntity,
        archiveEvent: vi.fn(),
        archiveRelation: storyCodexArchiveRelation,
        createEntity: storyCodexCreateEntity,
        createEvent: vi.fn(),
        createProfileField: storyCodexCreateProfileField,
        createRelation: storyCodexCreateRelation,
        listAttributeHistory: vi.fn(async () => []),
        listEntities: storyCodexListEntities,
        listEntityKinds: vi.fn(async () => []),
        listEntityPerspectives: vi.fn(async () => []),
        listEvents: vi.fn(async () => []),
        listProfileFields: storyCodexListProfileFields,
        // Категории вики — пустой список достаточен для этих тестов (не проверяют группировку
        // секций по категориям, см. story-entity-wiki-model.test.ts).
        listProfileFieldGroups: vi.fn(async () => []),
        listRelations: storyCodexListRelations,
        listRelationHistory: vi.fn(async () => []),
        updateEntity: storyCodexUpdateEntity,
        updateEvent: vi.fn(),
        updateProfileField: storyCodexUpdateProfileField,
        updateRelation: storyCodexUpdateRelation,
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

  if (hubView === 'map') {
    // Дашборд грузит story-хаб данные асинхронно (project/sessions/entities), поэтому кнопка
    // «Карта» появляется не сразу. Короткий таймаут: сценарии без story-хаба (chat/roleplay,
    // template-picker, ошибки загрузки) не должны терять ~секунду каждый впустую.
    const mapButton = await screen
      .findByRole('button', { name: 'Карта' }, { timeout: 300 })
      .catch(() => null);

    if (mapButton) {
      fireEvent.click(mapButton);
      // Ф5-снос hubView: «Карта» — теперь настоящая навигация роутера на /story/map (не смена
      // локального state), дожидаемся её перед тем, как вернуть управление тесту.
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/projects/${projectValue?.id}/story/map`);
      });
    }
  }

  return {
    router,
    journalList,
    memoryListProjectMemory,
    messagesSearch,
    projectsDelete,
    projectsSelectStoryTemplate,
    projectAiChatsGetSettings,
    projectAiChatsUpdateSettings,
    projectAiChatsListSettings,
    projectAiChatsDeleteSettings,
    projectsUpdateDetails,
    projectsUpdateStoryCanvasLayout,
    projectsUpdateStoryDraft,
    projectsUpdateStoryParameters,
    messagesListPage,
    chatRuntimeRegenerateAssistantMessage,
    chatRuntimeSendMessage,
    sessionsCreate,
    sessionsDelete,
    sessionsList,
    sessionsUpdate,
    storyCodexArchiveEntity,
    storyCodexArchiveRelation,
    storyCodexCreateEntity,
    storyCodexCreateProfileField,
    storyCodexCreateRelation,
    storyCodexListEntities,
    storyCodexListProfileFields,
    storyCodexListRelations,
    storyCodexUpdateEntity,
    storyCodexUpdateProfileField,
    storyCodexUpdateRelation,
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
      // Модели соавтора грузятся безусловно (не только на вкладке «Модель»), поэтому даже
      // тесты общего/архивного флоу нуждаются в этой заглушке — иначе overlay падает в isError.
      projectAiChats: {
        listSettings: vi.fn(async () => []),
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
    await renderProjectRoute();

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
    await renderProjectRoute();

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

  it('shows copilot dispatcher/executor model selects on the «Модель» tab, defaulting to inherit', async () => {
    await renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Модель' }));

    const dispatcherProvider = await screen.findByRole('combobox', {
      name: 'Диспетчер — Провайдер',
    });
    const executorProvider = screen.getByRole('combobox', { name: 'Исполнитель — Провайдер' });

    expect(dispatcherProvider).toHaveValue('');
    expect(executorProvider).toHaveValue('');
  });

  it('saves the copilot dispatcher model via projectAiChats.updateSettings on Save', async () => {
    const { projectAiChatsUpdateSettings } = await renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Модель' }));

    const dispatcherProvider = await screen.findByRole('combobox', {
      name: 'Диспетчер — Провайдер',
    });

    fireEvent.change(dispatcherProvider, { target: { value: 'provider-local' } });

    const dispatcherModel = await screen.findByRole('combobox', { name: 'Диспетчер — Модель' });

    await waitFor(() => expect(dispatcherModel).toHaveValue('model-chat'));

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(projectAiChatsUpdateSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'copilot-dispatcher',
        providerId: 'provider-local',
        chatModelId: 'model-chat',
        temperature: 0.7,
        topP: 1,
        settings: {},
      });
    });
  });

  it('deletes the copilot dispatcher row via projectAiChats.deleteSettings when switched back to inherit', async () => {
    const dispatcherRow = projectAiChatSettings({
      id: 'copilot-dispatcher-row',
      chatKey: 'copilot-dispatcher',
      providerId: 'provider-local',
      chatModelId: 'model-chat',
    });
    const { projectAiChatsDeleteSettings } = await renderProjectRoute({
      projectAiChatsListSettings: async () => [dispatcherRow],
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Модель' }));

    const dispatcherProvider = await screen.findByRole('combobox', {
      name: 'Диспетчер — Провайдер',
    });

    await waitFor(() => expect(dispatcherProvider).toHaveValue('provider-local'));

    fireEvent.change(dispatcherProvider, { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(projectAiChatsDeleteSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'copilot-dispatcher',
      });
    });
  });

  it('renames a project and updates the NSFW flag from the general tab', async () => {
    const { projectsUpdateDetails } = await renderProjectRoute();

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
    await renderProjectRoute();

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
    const { sessionsList } = await renderProjectRoute();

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
    const { projectsUpdateDetails } = await renderProjectRoute();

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
    const { projectsUpdateDetails } = await renderProjectRoute({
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
    const { projectsDelete, router } = await renderProjectRoute();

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
    const { messagesSearch, router } = await renderProjectRoute({ searchResults: [result] });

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
    const { journalList, memoryListProjectMemory } = await renderProjectRoute();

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
    const { router } = await renderProjectRoute({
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
    const { router } = await renderProjectRoute();

    fireEvent.click(await screen.findByRole('link', { name: /Основная сессия/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
    });
  });

  it('shows archived sessions through the session status filter', async () => {
    await renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));

    expect(await screen.findByRole('link', { name: /Архивная сессия/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
  });

  it('shows all project sessions through the all session status filter', async () => {
    await renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Архивная сессия/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Все' }));

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Архивная сессия/ })).toBeInTheDocument();
  });

  it('shows an empty state when there are no sessions for the current filter', async () => {
    await renderProjectRoute({ sessionsValue: [] });

    expect(await screen.findByText('Сессии проекта пока не найдены.')).toBeInTheDocument();
  });

  it('keeps project metadata visible when the project sessions fail to load', async () => {
    await renderProjectRoute({
      sessionsList: async () => {
        throw new Error('sessions failed');
      },
    });

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(screen.getByText('Не удалось открыть сессии проекта.')).toBeInTheDocument();
    expect(screen.queryByText('Не удалось загрузить проект.')).not.toBeInTheDocument();
  });

  it('shows a load error when project data cannot be loaded', async () => {
    await renderProjectRoute({ projectValue: null });

    expect(await screen.findByText('Не удалось загрузить проект.')).toBeInTheDocument();
  });

  it('creates a chat project session and navigates to its chat route', async () => {
    const { router, sessionsCreate, storyScenesCreate } = await renderProjectRoute();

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
    const { router, sessionsCreate, storyScenesCreate } = await renderProjectRoute({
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
    const { projectsSelectStoryTemplate } = await renderProjectRoute({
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
    // Выбор шаблона снимает template-pending гейт внутри уже смонтированного StoryProjectHub —
    // дашборд появляется сразу (Ф5-снос hubView: карта — отдельный роут, не режим внутри хаба).
    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть параметры истории' })).toBeInTheDocument();
    expect(screen.queryByText('Черновик пока пустой.')).not.toBeInTheDocument();
  });

  it('opens the story map from the dashboard and renders real codex nodes/edges', async () => {
    const nika = storyCodexEntity({
      attributes: {
        age: '13 лет',
        name: 'Ника',
        role: 'протагонист',
      },
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });
    const lighthouse = storyCodexEntity({
      attributes: {
        name: 'Дом у маяка',
      },
      id: 'location-lighthouse-house',
      kindId: 'location',
      label: 'Дом у маяка',
      summary: 'точка летних каникул и семейных тайн.',
    });
    const canonRule = storyCodexEntity({
      id: 'rule-memory',
      kindId: 'rule',
      label: 'Правило памяти',
      summary: 'утвержденные факты не переписываются без ревью.',
    });

    const { router } = await renderProjectRoute({
      hubView: 'dashboard',
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [nika, lighthouse, canonRule],
      storyCodexRelationsValue: [
        storyCodexRelation({
          id: 'relation-nika-house',
          relationType: 'ключевая локация',
          sourceEntityId: 'character-nika',
          strength: 60,
          targetEntityId: 'location-lighthouse-house',
        }),
      ],
    });

    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Карта' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/map');
    });
    // «Просто карта» (Ф5-снос hubView): без layerRail/заголовка/тулбаров — только сущности,
    // между которыми бывают связи, и связи между ними. rule (канон) на карту не попадает.
    expect(screen.getByRole('region', { name: 'Карта истории' })).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Слои карты истории' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Ника' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Дом у маяка' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Правило памяти' })).not.toBeInTheDocument();
    expect(await screen.findByText('ключевая локация')).toBeInTheDocument();
  });

  it('shows an empty-state placeholder on the map for an empty real codex', async () => {
    const { router } = await renderProjectRoute({
      hubView: 'dashboard',
      projectValue: project({
        title: 'Пустая история',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [],
      storyCodexRelationsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Пустая история' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Карта' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/map');
    });
    expect(await screen.findByText('На карте пока пусто')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Максим' })).not.toBeInTheDocument();
  });

  it('sizes map zones for many nodes without overlaps (12 characters, 10 locations)', async () => {
    const characters = Array.from({ length: 12 }, (_, index) =>
      storyCodexEntity({
        id: `character-${index + 1}`,
        label: `Персонаж ${index + 1}`,
        summary: 'Короткая карточка персонажа.',
      }),
    );
    const locations = Array.from({ length: 10 }, (_, index) =>
      storyCodexEntity({
        id: `location-${index + 1}`,
        kindId: 'location',
        label: `Локация ${index + 1}`,
        summary: 'Короткая карточка локации.',
      }),
    );

    await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/map'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка\nБольшой черновик с множеством сущностей.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [...characters, ...locations],
    });

    expect(await screen.findByRole('button', { name: 'Персонаж 1' })).toBeInTheDocument();

    const readGroupBox = (layerId: string) => {
      const group = screen.getByTestId(`story-hub-group-${layerId}`);
      const x = Number(group.getAttribute('data-map-x'));
      const y = Number(group.getAttribute('data-map-y'));
      const width = Number(group.getAttribute('data-map-width'));
      const height = Number(group.getAttribute('data-map-height'));

      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      expect(Number.isFinite(width)).toBe(true);
      expect(Number.isFinite(height)).toBe(true);

      return { bottom: y + height, height, right: x + width, width, x, y };
    };
    // Порядок в ряду: characters, groups, locations (groups пустая — но зона всё равно есть).
    const charactersBox = readGroupBox('characters');
    const groupsBox = readGroupBox('groups');
    const locationsBox = readGroupBox('locations');

    expect(groupsBox.x - charactersBox.right).toBeGreaterThanOrEqual(320);
    expect(groupsBox.y).toBe(charactersBox.y);
    expect(locationsBox.x - groupsBox.right).toBeGreaterThanOrEqual(320);
  });

  it('restores a saved v2 canvas layout and ignores a stale v1 layout', async () => {
    const nika = storyCodexEntity({
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });

    await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/map'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
          canvasLayout: {
            version: 2,
            groups: [
              {
                id: 'characters-zone',
                position: { x: 420, y: 640 },
                size: { width: 860, height: 620 },
              },
            ],
            nodes: [
              {
                id: 'character-nika',
                position: { x: 180, y: 140 },
              },
            ],
          },
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [nika],
    });

    const charactersGroup = await screen.findByTestId('story-hub-group-characters');
    const nikaNode = await screen.findByRole('button', { name: 'Ника' });

    expect(charactersGroup).toHaveAttribute('data-map-x', '420');
    expect(charactersGroup).toHaveAttribute('data-map-y', '640');
    expect(charactersGroup).toHaveAttribute('data-map-width', '860');
    expect(charactersGroup).toHaveAttribute('data-map-height', '620');
    expect(nikaNode).toHaveAttribute('data-map-x', '180');
    expect(nikaNode).toHaveAttribute('data-map-y', '140');
  });

  it('ignores a v1 canvasLayout and applies the v2 auto-layout instead', async () => {
    const nika = storyCodexEntity({
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });

    await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/map'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
          canvasLayout: {
            version: 1,
            groups: [
              {
                id: 'characters-zone',
                position: { x: 9999, y: 9999 },
                size: { width: 860, height: 620 },
              },
            ],
            nodes: [{ id: 'character-nika', position: { x: 9999, y: 9999 } }],
          },
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [nika],
    });

    const charactersGroup = await screen.findByTestId('story-hub-group-characters');

    // v1 отброшен целиком — координаты не 9999, а стандартная v2-стартовая позиция зоны.
    expect(charactersGroup).toHaveAttribute('data-map-x', '180');
    expect(charactersGroup).toHaveAttribute('data-map-y', '120');
  });

  it('opens project settings from the Story Hub dashboard', async () => {
    await renderProjectRoute({
      hubView: 'dashboard',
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

    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    const titleInput = await within(dialog).findByRole('textbox', { name: 'Название проекта' });

    expect(titleInput).toHaveValue('Тихий город');
    expect(within(dialog).getByRole('checkbox', { name: 'NSFW' })).not.toBeChecked();
    expect(within(dialog).getByRole('tab', { name: 'Провайдер' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'Модель' })).toBeInTheDocument();
  });

  it('opens the storyline (quest) wiki, migrates legacy attributes into current segments, edits a segment and the lead, saves via storyCodex.updateEntity (Ф3d-снос классики)', async () => {
    const storyline = storyCodexEntity({
      attributes: {
        // Легаси-ключи классики (question/conflict/progression) — вики обязана прочитать их в
        // текущие сегменты (dramatic_question/engine/beats) при сборке документа, а первое же
        // сохранение обязано закрепить миграцию в БД (см. migrateStoryQuestLegacyAttributes).
        question: 'Смогут ли Максим и Алина снова доверять друг другу?',
        conflict: 'обида Максима; попытка Алины вернуть тепло',
        progression: 'поездка в деревню; первое столкновение; общий выбор у реки',
        name: 'Примирение брата и сестры',
        profileStatus: 'candidate',
        related_entities: 'Максим; Алина; Дом бабушки',
        state: 'активна',
      },
      id: 'storyline-siblings',
      kindId: 'quest',
      label: 'Примирение брата и сестры',
      summary: 'Главная эмоциональная линия летней истории.',
    });
    const { router, storyCodexCreateEntity, storyCodexUpdateEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/storylines/storyline-siblings/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Максим и Алина едут в деревню и постепенно проверяют связь.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [storyline],
      storyProfileFieldsValue: [
        storyProfileField({
          id: 'storyline-name',
          key: 'name',
          kindId: 'quest',
          label: 'Название',
          storagePath: 'attributes.name',
          isSystem: true,
          sortOrder: 20,
          valueFormat: 'free_text',
          fieldType: 'short_text',
        }),
        storyProfileField({
          id: 'storyline-question',
          key: 'dramatic_question',
          kindId: 'quest',
          label: 'Драматический вопрос',
          storagePath: 'attributes.dramatic_question',
          sortOrder: 30,
          valueFormat: 'free_text',
          fieldType: 'short_text',
          settings: { group: 'core' },
        }),
        storyProfileField({
          id: 'storyline-engine',
          key: 'engine',
          kindId: 'quest',
          label: 'Движок',
          storagePath: 'attributes.engine',
          sortOrder: 40,
          valueFormat: 'compact_tags',
          settings: { group: 'core' },
        }),
        storyProfileField({
          id: 'storyline-beats',
          key: 'beats',
          kindId: 'quest',
          label: 'Биты',
          storagePath: 'attributes.beats',
          sortOrder: 70,
          valueFormat: 'compact_tags',
          settings: { group: 'development' },
        }),
      ],
    });

    expect(
      await screen.findByRole('heading', { name: 'Примирение брата и сестры' }),
    ).toBeInTheDocument();
    // Легаси-миграция при СБОРКЕ документа: значения из question/conflict/progression рендерятся
    // как текст сегментов dramatic_question/engine/beats, а не пустуют.
    expect(
      screen.getByText(/Смогут ли Максим и Алина снова доверять друг другу\?/),
    ).toBeInTheDocument();
    expect(screen.getByText(/обида Максима; попытка Алины вернуть тепло/)).toBeInTheDocument();

    // Сегмент профиля (dramatic_question) — инлайн-редактирование на месте, кликом по сегменту.
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Драматический вопрос»' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Драматический вопрос' }), {
      target: { value: 'Смогут ли брат и сестра вернуть доверие?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'storyline-siblings',
        attributes: expect.objectContaining({
          beats: 'поездка в деревню; первое столкновение; общий выбор у реки',
          dramatic_question: 'Смогут ли брат и сестра вернуть доверие?',
          engine: 'обида Максима; попытка Алины вернуть тепло',
          name: 'Примирение брата и сестры',
          related_entities: 'Максим; Алина; Дом бабушки',
          state: 'активна',
        }),
        attributeVisibility: expect.objectContaining({
          dramatic_question: expect.any(String),
        }),
      });
    });
    // Легаси-миграция закреплена в БД первым же сохранением: клон уже не несёт старые ключи.
    const firstSaveAttributes = storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes;
    expect(firstSaveAttributes).not.toHaveProperty('question');
    expect(firstSaveAttributes).not.toHaveProperty('conflict');
    expect(firstSaveAttributes).not.toHaveProperty('progression');
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(firstSaveAttributes).not.toHaveProperty('profileStatus');

    // Лид (шапка) — карандаш открывает инлайн-форму лида: только имя/описание (quest не
    // несёт age/gender/importance; видимость сущности снесена).
    fireEvent.click(screen.getByRole('button', { name: 'Изменить шапку' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Описание' }), {
      target: { value: 'Обновлённое описание линии.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenLastCalledWith({
        projectId: 'project-1',
        id: 'storyline-siblings',
        attributes: expect.objectContaining({
          name: 'Примирение брата и сестры',
          // Полный клон: сегмент, сохранённый шагом раньше, остаётся в патче лида.
          dramatic_question: 'Смогут ли брат и сестра вернуть доверие?',
        }),
        summary: 'Обновлённое описание линии.',
      });
    });
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Поля профиля' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/profile-fields/quest');
    });
  });

  it('archives a storyline (quest) from its wiki after confirmation (Ф3d-снос классики)', async () => {
    const storyline = storyCodexEntity({
      attributes: {
        name: 'Примирение брата и сестры',
        profileStatus: 'candidate',
      },
      id: 'storyline-siblings',
      kindId: 'quest',
      label: 'Примирение брата и сестры',
      summary: 'Главная эмоциональная линия.',
    });
    const { router, storyCodexArchiveEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/storylines/storyline-siblings/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Максим и Алина едут в деревню.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [storyline],
    });

    expect(
      await screen.findByRole('heading', { name: 'Примирение брата и сестры' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Архивировать' }));

    const dialog = await screen.findByRole('dialog', { name: 'Архивировать сущность?' });

    expect(within(dialog).getByText('Примирение брата и сестры')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Архивировать' }));

    await waitFor(() => {
      expect(storyCodexArchiveEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'storyline-siblings',
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('opens the canon (rule) wiki from the TOC, edits the fact segment and the status select inline (Ф3d-снос классики)', async () => {
    const ritual = storyCodexEntity({
      attributes: {
        fact: 'Обряд навсегда привязывает Алину к деревне.',
        name: 'Обряд привязки',
        profileStatus: 'confirmed',
        status: 'принято',
      },
      id: 'canon-ritual',
      kindId: 'rule',
      label: 'Обряд привязки',
      refSlug: 'RULE_RITUAL_1',
      summary: 'Принятый факт истории.',
    });
    const { router, storyCodexUpdateEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/canon/canon-ritual/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про обряд.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [ritual],
      storyProfileFieldsValue: [
        storyProfileField({
          id: 'canon-name',
          key: 'name',
          kindId: 'rule',
          label: 'Название',
          storagePath: 'attributes.name',
          isSystem: true,
          sortOrder: 20,
          valueFormat: 'free_text',
          fieldType: 'short_text',
        }),
        storyProfileField({
          id: 'canon-fact',
          key: 'fact',
          kindId: 'rule',
          label: 'Факт',
          storagePath: 'attributes.fact',
          sortOrder: 100,
          valueFormat: 'free_text',
          fieldType: 'short_text',
          settings: { group: 'core' },
        }),
        storyProfileField({
          id: 'canon-status',
          key: 'status',
          kindId: 'rule',
          label: 'Статус',
          storagePath: 'attributes.status',
          sortOrder: 110,
          valueFormat: 'enum_one',
          fieldType: 'select',
          settings: { options: ['принято', 'секрет', 'гипотеза', 'отклонено'], group: 'core' },
        }),
      ],
    });

    // Открываем вики канона из TOC (панель оглавления кодекса общая для всех видов).
    expect(
      await screen.findByRole('heading', { name: 'Обряд привязки' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Обряд навсегда привязывает Алину к деревне/)).toBeInTheDocument();

    // Инлайн-правка факта (short_text сегмент).
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Факт»' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Факт' }), {
      target: { value: 'Обряд теперь можно снять только новой клятвой.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'canon-ritual',
        attributes: expect.objectContaining({
          fact: 'Обряд теперь можно снять только новой клятвой.',
          name: 'Обряд привязки',
          status: 'принято',
        }),
        attributeVisibility: expect.objectContaining({ fact: expect.any(String) }),
      });
    });

    // select-сегмент статуса — опции берутся из settings.options поля (не из снесённого
    // canonStatusOptions классики).
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Статус»' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Статус' }), {
      target: { value: 'секрет' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenLastCalledWith({
        projectId: 'project-1',
        id: 'canon-ritual',
        attributes: expect.objectContaining({
          fact: 'Обряд теперь можно снять только новой клятвой.',
          status: 'секрет',
        }),
        attributeVisibility: expect.objectContaining({ status: expect.any(String) }),
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1/story/canon/canon-ritual/wiki');
  });



  it('opens a relation settings screen from the story map and saves relation details', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      summary: '12 лет.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      refSlug: 'CH_ALINA_1',
      summary: '14 лет.',
    });
    const siblingRelation = storyCodexRelation({
      attributes: {
        dynamics: 'обида; попытка вернуть близость',
        summary: 'Брат и сестра с напряженной близостью.',
      },
      id: 'relation-siblings',
      relationType: 'брат и сестра',
      sourceEntityId: 'character-maxim',
      strength: 45,
      targetEntityId: 'character-alina',
    });
    const { router, storyCodexArchiveRelation, storyCodexUpdateRelation } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/map'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Максим и Алина едут в деревню.',
        },
      }),
      storyCodexEntitiesValue: [maxim, alina],
      storyCodexRelationsValue: [siblingRelation],
    });

    expect(
      await screen.findByRole('button', { name: 'Открыть связь брат и сестра' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть связь брат и сестра' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/relations/relation-siblings',
      );
    });
    // Карта несёт свой путь возврата в search (ТЗ 2c) — «Назад…» на экране связи должен вести
    // сюда же, а не всегда на пульт.
    expect(router.state.location.search).toEqual({ back: '/projects/project-1/story/map' });
    expect(await screen.findByRole('heading', { name: 'Редактор связи' })).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Максим (CH_MAKSIM_1)' })).toHaveLength(2);
    expect(screen.getAllByRole('option', { name: 'Максим (CH_MAKSIM_1)' })[0]).toHaveValue(
      'character-maxim',
    );
    expect(screen.getAllByRole('option', { name: 'Алина (CH_ALINA_1)' })).toHaveLength(2);
    expect(screen.getAllByRole('option', { name: 'Алина (CH_ALINA_1)' })[0]).toHaveValue(
      'character-alina',
    );
    expect(screen.getAllByText('Максим (CH_MAKSIM_1)')).toHaveLength(3);
    expect(screen.getAllByText('Алина (CH_ALINA_1)')).toHaveLength(3);

    fireEvent.change(screen.getByLabelText('Тип связи'), {
      target: { value: 'старший конфликт' },
    });
    fireEvent.click(screen.getByLabelText('Приватная (секрет)'));
    fireEvent.change(screen.getByLabelText('Сводка'), {
      target: { value: 'Максим обижен, Алина пытается сохранить тепло.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить связь' }));

    await waitFor(() => {
      expect(storyCodexUpdateRelation).toHaveBeenCalledWith({
        attributes: expect.objectContaining({
          summary: 'Максим обижен, Алина пытается сохранить тепло.',
        }),
        id: 'relation-siblings',
        projectId: 'project-1',
        relationType: 'старший конфликт',
        reachJson: { all: false, holders: [] },
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Вывести связь из игры' }));
    fireEvent.click(screen.getByRole('button', { name: 'Вывести из игры' }));

    await waitFor(() => {
      expect(storyCodexArchiveRelation).toHaveBeenCalledWith({
        id: 'relation-siblings',
        projectId: 'project-1',
      });
    });
    // Связь была открыта с карты — «Назад…» после архивации возвращает на карту (ТЗ 2c: карта
    // несёт свой путь возврата через search-параметр back), а не всегда на пульт проекта.
    expect(router.state.location.pathname).toBe('/projects/project-1/story/map');
  });








  it('opens the character wiki from the map, edits a segment and the lead inline, saving via storyCodex.updateEntity (Ф0-снос классики)', async () => {
    const maxim = storyCodexEntity({
      attributes: {
        age: '12 лет',
        appearance:
          'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
        // Непустое стартовое значение — сегмент по умолчанию скрыт, пока не заполнен
        // (showEmptyFields=false), кнопка «Изменить «Цели»» должна быть видна сразу.
        goals: 'старая цель',
        importance: 3,
        name: 'Максим',
        profileStatus: 'candidate',
      },
      id: 'character-maxim',
      label: 'Максим',
      summary: '12 лет, прячет обиду за иронией.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      label: 'Алина',
      refSlug: 'CH_ALINA_1',
      summary: 'Старшая сестра Максима.',
    });
    const { router, storyCodexCreateEntity, storyCodexUpdateEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/map'],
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
      storyCodexEntitiesValue: [maxim, alina],
      storyCodexRelationsValue: [
        storyCodexRelation({
          id: 'relation-siblings',
          relationType: 'брат/сестра',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'character-alina',
        }),
        storyCodexRelation({
          id: 'relation-missing-target',
          relationType: 'архивная зацепка',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'missing-internal-location',
        }),
      ],
    });

    // «Просто карта» (Ф5-снос hubView): клик по ноде сразу ведёт на вики, без промежуточного
    // быстрого просмотра — тот жил в StoryProjectHubCanvas/-Overlays и снесён вместе с канвасом.
    const maximNode = await screen.findByRole('button', { name: 'Максим' });
    fireEvent.click(maximNode);

    // Ф0-снос классики: вики теперь единственная поверхность — навигация с карты ведёт прямо туда,
    // «Классической формы» больше нет вовсе.
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/characters/character-maxim/wiki',
      );
    });
    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    // Вики рендерит связи своим форматом (Связи-секция документа): имя цели + стрелка направления +
    // тип связи — не классический "имя (слаг) -> имя (слаг)".
    expect(await screen.findByText('→ брат/сестра')).toBeInTheDocument();
    expect(await screen.findByText('→ архивная зацепка')).toBeInTheDocument();
    expect(screen.getAllByText('Алина')).not.toHaveLength(0);
    expect(screen.getByText('Неизвестная сущность')).toBeInTheDocument();
    expect(screen.queryByText('missing-internal-location')).not.toBeInTheDocument();

    // Сегмент профиля (goals) — инлайн-редактирование на месте, кликом по сегменту.
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Цели»' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Цели' }), {
      target: { value: 'помириться с сестрой; не признавать это напрямую' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-maxim',
        attributes: expect.objectContaining({
          name: 'Максим',
          age: '12 лет',
          importance: 3,
          appearance:
            'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
          goals: 'помириться с сестрой; не признавать это напрямую',
        }),
        attributeVisibility: expect.objectContaining({ goals: expect.any(String) }),
      });
    });
    // Легаси-чистка (снос статусной модели) применяется к обеим патч-функциям — сегмент тоже её
    // задевает, потому что и он несёт полный клон attributes.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );

    // Лид (шапка) — карандаш открывает инлайн-форму лида: возраст/важность для character.
    fireEvent.click(screen.getByRole('button', { name: 'Изменить шапку' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Важность' }), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenLastCalledWith({
        projectId: 'project-1',
        id: 'character-maxim',
        attributes: expect.objectContaining({
          name: 'Максим',
          age: '12 лет',
          importance: 5,
          appearance:
            'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
          // Полный клон: сегмент, сохранённый шагом раньше, остаётся в патче лида.
          goals: 'помириться с сестрой; не признавать это напрямую',
        }),
        summary: '12 лет, прячет обиду за иронией.',
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();
  });

  it('opens the location wiki from the map, edits an empty and a filled segment inline, saving via storyCodex.updateEntity (Ф0-снос классики)', async () => {
    const house = storyCodexEntity({
      attributes: {
        atmosphere: 'уютное лето; скрытая тревога',
        name: 'Дом бабушки',
        profileStatus: 'candidate',
        type: 'дом; семейная база',
        visual: 'старый деревянный дом; веранда; заросший сад',
      },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      summary: 'Деревянный дом с верандой и база летних каникул.',
    });
    const { router, storyCodexCreateEntity, storyCodexUpdateEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/map'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про дом бабушки и реку.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [house],
      storyProfileFieldsValue: [
        storyProfileField({
          id: 'location-name',
          key: 'name',
          kindId: 'location',
          label: 'Название',
          storagePath: 'attributes.name',
          isSystem: true,
          sortOrder: 20,
          valueFormat: 'free_text',
          fieldType: 'short_text',
        }),
        storyProfileField({
          id: 'location-type',
          key: 'type',
          kindId: 'location',
          label: 'Тип',
          storagePath: 'attributes.type',
          sortOrder: 30,
          valueFormat: 'compact_tags',
        }),
        storyProfileField({
          id: 'location-visual',
          key: 'visual',
          kindId: 'location',
          label: 'Визуал',
          storagePath: 'attributes.visual',
          sortOrder: 40,
          valueFormat: 'sd_visual_tags',
        }),
        storyProfileField({
          id: 'location-secrets',
          key: 'secrets',
          kindId: 'location',
          label: 'Секреты',
          storagePath: 'attributes.secrets',
          sortOrder: 80,
          valueFormat: 'compact_tags',
        }),
      ],
    });

    // «Просто карта» (Ф5-снос hubView): клик по ноде сразу ведёт на вики, без промежуточного
    // быстрого просмотра.
    fireEvent.click(await screen.findByRole('button', { name: 'Дом бабушки' }));

    // Ф0-снос классики: вики — единственная поверхность, «Классической формы» больше нет.
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/locations/location-house/wiki',
      );
    });
    expect(await screen.findByRole('heading', { name: 'Дом бабушки' })).toBeInTheDocument();

    // Заполненный сегмент (visual) — редактируется сразу.
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Визуал»' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Визуал' }), {
      target: { value: 'старый деревянный дом; широкая веранда; яблони у забора' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          attributes: expect.objectContaining({
            visual: 'старый деревянный дом; широкая веранда; яблони у забора',
          }),
        }),
      );
    });

    // Пустой сегмент (secrets) — скрыт по умолчанию, «Показать пустые» открывает его как
    // «+ добавить…» — тот же клик создаёт значение поля.
    fireEvent.click(await screen.findByRole('button', { name: /Показать пустые/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Секреты»' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Секреты' }), {
      target: { value: 'подпол под кухней; старый ключ за наличником' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenLastCalledWith({
        projectId: 'project-1',
        id: 'location-house',
        attributes: {
          atmosphere: 'уютное лето; скрытая тревога',
          name: 'Дом бабушки',
          secrets: 'подпол под кухней; старый ключ за наличником',
          type: 'дом; семейная база',
          // Полный клон: сохранение первого сегмента (visual) уже отразилось на снапшоте entity,
          // которое читает этот патч.
          visual: 'старый деревянный дом; широкая веранда; яблони у забора',
        },
        attributeVisibility: expect.any(Object),
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();
  });

  it('opens the group (faction) wiki, edits a segment inline and opens profile fields (Ф0-снос классики)', async () => {
    const family = storyCodexEntity({
      attributes: {
        members_summary: 'Максим; Алина; бабушка',
        name: 'Семья Максимовых',
        profileStatus: 'candidate',
        role: 'летняя семья; источник давления и заботы',
        type: 'семья',
      },
      id: 'faction-family',
      kindId: 'faction',
      label: 'Семья Максимовых',
      summary: 'Семья, вокруг которой собирается летняя история.',
    });
    const { router, storyCodexCreateEntity, storyCodexUpdateEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/groups/faction-family/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про семью Максимовых.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [family],
      storyProfileFieldsValue: [
        storyProfileField({
          id: 'group-name',
          key: 'name',
          kindId: 'faction',
          label: 'Название',
          storagePath: 'attributes.name',
          isSystem: true,
          sortOrder: 20,
          valueFormat: 'free_text',
          fieldType: 'short_text',
        }),
        storyProfileField({
          id: 'group-type',
          key: 'type',
          kindId: 'faction',
          label: 'Тип',
          storagePath: 'attributes.type',
          sortOrder: 30,
          valueFormat: 'compact_tags',
        }),
        storyProfileField({
          id: 'group-members-summary',
          key: 'members_summary',
          kindId: 'faction',
          label: 'Участники',
          storagePath: 'attributes.members_summary',
          sortOrder: 40,
          valueFormat: 'compact_tags',
        }),
        storyProfileField({
          id: 'group-conflicts',
          key: 'conflicts',
          kindId: 'faction',
          label: 'Конфликты',
          storagePath: 'attributes.conflicts',
          sortOrder: 80,
          valueFormat: 'compact_tags',
        }),
      ],
    });

    expect(await screen.findByRole('heading', { name: 'Семья Максимовых' })).toBeInTheDocument();

    // conflicts не заполнено в фикстуре — пустой сегмент, «Показать пустые» открывает его.
    fireEvent.click(await screen.findByRole('button', { name: /Показать пустые/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Конфликты»' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Конфликты' }), {
      target: { value: 'Максим спорит с Алиной; взрослые скрывают старую ссору' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'faction-family',
        attributes: {
          conflicts: 'Максим спорит с Алиной; взрослые скрывают старую ссору',
          members_summary: 'Максим; Алина; бабушка',
          name: 'Семья Максимовых',
          role: 'летняя семья; источник давления и заботы',
          type: 'семья',
        },
        attributeVisibility: expect.any(Object),
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();

    // «Поля профиля» — IconButton в шапке вики (заменил кнопку внутри классической формы).
    fireEvent.click(screen.getByRole('button', { name: 'Поля профиля' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/profile-fields/faction',
      );
    });
  });

  it('archives a group (faction) from its wiki after confirmation (Ф0-снос классики)', async () => {
    const family = storyCodexEntity({
      attributes: {
        name: 'Семья Максимовых',
        profileStatus: 'candidate',
      },
      id: 'faction-family',
      kindId: 'faction',
      label: 'Семья Максимовых',
      summary: 'Семейный круг летней истории.',
    });
    const { router, storyCodexArchiveEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/groups/faction-family/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про семью Максимовых.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [family],
    });

    expect(await screen.findByRole('heading', { name: 'Семья Максимовых' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Архивировать' }));

    const dialog = await screen.findByRole('dialog', { name: 'Архивировать сущность?' });

    expect(within(dialog).getByText('Семья Максимовых')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Архивировать' }));

    await waitFor(() => {
      expect(storyCodexArchiveEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'faction-family',
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('archives a character from its wiki after confirmation (Ф0-снос классики)', async () => {
    const maxim = storyCodexEntity({
      attributes: {
        age: '12 лет',
        name: 'Максим',
        profileStatus: 'candidate',
      },
      id: 'character-maxim',
      label: 'Максим',
      summary: '12 лет, прячет обиду за иронией.',
    });
    const { router, storyCodexArchiveEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/characters/character-maxim/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [maxim],
    });

    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Архивировать' }));

    const dialog = await screen.findByRole('dialog', { name: 'Архивировать сущность?' });

    expect(within(dialog).getByText('Максим')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Архивировать' }));

    await waitFor(() => {
      expect(storyCodexArchiveEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-maxim',
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('does not call the archive channel when the confirm dialog is cancelled from the wiki (Ф0-снос классики)', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      label: 'Максим',
    });
    const { storyCodexArchiveEntity } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/characters/character-maxim/wiki'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [maxim],
    });

    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Архивировать' }));

    const dialog = await screen.findByRole('dialog', { name: 'Архивировать сущность?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('dialog', { name: 'Архивировать сущность?' })).not.toBeInTheDocument();
    expect(storyCodexArchiveEntity).not.toHaveBeenCalled();
  });

  it('renders only enabled character profile fields as wiki segments (Ф0-снос классики)', async () => {
    const storyCodexListProfileFields = vi.fn(
      async (input: IpcRequest<'storyCodex:listProfileFields'>) =>
        [
          storyProfileField({
            id: 'field-role',
            key: 'role',
            label: 'Роль',
            storagePath: 'attributes.role',
            isSystem: true,
            sortOrder: 30,
          }),
          storyProfileField({
            id: 'field-appearance',
            key: 'appearance',
            label: 'Внешность',
            storagePath: 'attributes.appearance',
            isEnabled: false,
            sortOrder: 100,
          }),
          storyProfileField({
            id: 'field-goals',
            key: 'goals',
            label: 'Цели',
            storagePath: 'attributes.goals',
            isEnabled: true,
            sortOrder: 180,
          }),
        ].filter((field) => input.includeDisabled === true || field.isEnabled),
    );

    await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/characters/character-maxim/wiki'],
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
      storyCodexEntitiesValue: [
        storyCodexEntity({
          attributes: {
            goals: 'найти общий язык с сестрой',
            name: 'Максим',
            role: 'младший брат',
          },
          id: 'character-maxim',
        }),
      ],
      storyCodexListProfileFields,
    });

    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Изменить «Роль»' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Изменить «Цели»' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Изменить «Внешность»' })).not.toBeInTheDocument();
    // includeDisabled: экран запрашивает и выключенные поля (ключи нужны для вычисления
    // атрибутов-«сирот»), но сегментами рендерит только включённые — это проверено выше.
    expect(storyCodexListProfileFields).toHaveBeenCalledWith({
      projectId: 'project-1',
      kindId: 'character',
      includeDisabled: true,
    });
  });

  it('opens the story draft screen from the hub without showing draft text inline', async () => {
    const { router } = await renderProjectRoute({
      hubView: 'dashboard',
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

    // Черновик открывается через карточку «Замысел» дашборда — на карте её больше нет
    // (Ф5-снос hubView: канвасная кнопка «Открыть черновик» ушла вместе с layerRail).
    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();
    expect(screen.queryByText('Тайный черновик виден только в редакторе.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Замысел/u }));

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

  it('opens and saves the story parameters screen from the hub', async () => {
    const { projectsUpdateStoryParameters, router } = await renderProjectRoute({
      hubView: 'dashboard',
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик уже есть.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть параметры истории' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/parameters');
    });
    expect(await screen.findByRole('heading', { name: 'Параметры истории' })).toBeInTheDocument();
    // Ф0c: полный каталог параметров спрятан за кнопкой — по умолчанию видны только пресеты.
    fireEvent.click(await screen.findByRole('button', { name: /Показать весь каталог/u }));
    expect(await screen.findByRole('button', { name: /Драма/u })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Эротика/u })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Драма/u }));
    fireEvent.click(screen.getByRole('button', { name: /Медленный/u }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Заметки к параметрам истории' }), {
      target: { value: 'Не давить хоррором, держать семейный конфликт.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить параметры' }));

    await waitFor(() => {
      expect(projectsUpdateStoryParameters).toHaveBeenCalledWith({
        projectId: 'project-1',
        parameters: expect.objectContaining({
          genres: ['Слайс-оф-лайф', 'Драма'],
          notes: 'Не давить хоррором, держать семейный конфликт.',
          pace: 'Медленный',
        }),
      });
    });
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();
  });

  it('shows 18+ story parameter choices only for NSFW projects', async () => {
    await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/parameters'],
      projectValue: project({
        nsfw: true,
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик уже есть.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Параметры истории' })).toBeInTheDocument();
    // Ф0c: жанровые кнопки живут в полном каталоге за кнопкой.
    fireEvent.click(await screen.findByRole('button', { name: /Показать весь каталог/u }));
    expect(await screen.findByRole('button', { name: /Эротика/u })).toBeInTheDocument();
  });

  it('opens character profile field settings and disables an optional field', async () => {
    const { storyCodexUpdateProfileField } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/profile-fields/character'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик уже есть.',
        },
      }),
      sessionsValue: [],
    });

    expect(
      await screen.findByRole('heading', { name: 'Поля профиля: Персонажи' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Метка')).toBeInTheDocument();
    expect(await screen.findByText('Внешность')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Отключить Метка' })).toBeDisabled();

    const appearanceCard = screen.getByText('Внешность').closest('article');

    expect(appearanceCard).not.toBeNull();
    expect(within(appearanceCard as HTMLElement).queryByText('Включено')).not.toBeInTheDocument();
    expect(
      within(appearanceCard as HTMLElement).getByRole('button', {
        name: 'Редактировать Внешность',
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Отключить Внешность' }));

    await waitFor(() => {
      expect(storyCodexUpdateProfileField).toHaveBeenCalledWith({
        projectId: 'project-1',
        fieldId: 'field-appearance',
        isEnabled: false,
      });
    });
  });

  it('opens an existing profile field for editing and saves its typed settings', async () => {
    const { router, storyCodexUpdateProfileField } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/profile-fields/character'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик уже есть.',
        },
      }),
      sessionsValue: [],
      storyProfileFieldsValue: [
        storyProfileField({
          description: 'Оценка внешней привлекательности персонажа.',
          fieldType: 'number',
          id: 'field-attractiveness',
          key: 'attractiveness_level',
          label: 'Уровень привлекательности',
          promptHint: 'Введите число от 1 до 10.',
          settings: {
            max: 10,
            min: 1,
            step: 1,
            unit: 'ур.',
          },
          sortOrder: 190,
          storagePath: 'attributes.attractiveness_level',
          valueFormat: 'number',
        }),
      ],
    });

    expect(
      await screen.findByRole('heading', { name: 'Поля профиля: Персонажи' }),
    ).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Редактировать Уровень привлекательности' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Редактирование поля: Персонажи' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Ключ поля' })).toBeDisabled();
    expect(screen.getByDisplayValue('attractiveness_level')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Максимум' })).toHaveValue('10');

    fireEvent.change(screen.getByRole('textbox', { name: 'Название поля' }), {
      target: { value: 'Уровень харизмы' },
    });
    fireEvent.change(screen.getByLabelText('Тип поля'), {
      target: { value: 'select' },
    });
    fireEvent.change(screen.getByLabelText('Формат значения'), {
      target: { value: 'enum_many' },
    });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Варианты выбора' }), {
      target: { value: 'низкий\nсредний\nвысокий' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Подсказка AI' }), {
      target: { value: 'Выберите один или несколько уровней харизмы.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить поле профиля' }));

    await waitFor(() => {
      expect(storyCodexUpdateProfileField).toHaveBeenCalledWith({
        description: 'Оценка внешней привлекательности персонажа.',
        fieldId: 'field-attractiveness',
        fieldType: 'select',
        includeInContext: true,
        isRequired: false,
        label: 'Уровень харизмы',
        projectId: 'project-1',
        promptHint: 'Выберите один или несколько уровней харизмы.',
        settings: { options: ['низкий', 'средний', 'высокий'] },
        valueFormat: 'enum_many',
      });
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/profile-fields/character',
      );
    });
    expect(await screen.findByText('Уровень харизмы')).toBeInTheDocument();
  });

  it('saves a profile field label without resending unchanged schema fields', async () => {
    const { storyCodexUpdateProfileField } = await renderProjectRoute({
      initialEntries: [
        '/projects/project-1/story/profile-fields/character/field-attractiveness/edit',
      ],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик уже есть.',
        },
      }),
      sessionsValue: [],
      storyProfileFieldsValue: [
        storyProfileField({
          description: 'Оценка внешней привлекательности персонажа.',
          fieldType: 'number',
          id: 'field-attractiveness',
          key: 'attractiveness_level',
          label: 'Уровень привлекательности',
          promptHint: 'Введите число от 1 до 10.',
          settings: {
            max: 10,
            min: 1,
            step: 1,
            unit: 'ур.',
          },
          sortOrder: 190,
          storagePath: 'attributes.attractiveness_level',
          valueFormat: 'number',
        }),
      ],
    });

    expect(
      await screen.findByRole('heading', { name: 'Редактирование поля: Персонажи' }),
    ).toBeInTheDocument();

    fireEvent.change(await screen.findByRole('textbox', { name: 'Название поля' }), {
      target: { value: 'Привлекательность' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить поле профиля' }));

    await waitFor(() => {
      expect(storyCodexUpdateProfileField).toHaveBeenCalled();
    });
    const input = storyCodexUpdateProfileField.mock.calls.at(-1)?.[0];

    expect(input).toMatchObject({
      fieldId: 'field-attractiveness',
      label: 'Привлекательность',
      projectId: 'project-1',
    });
    expect(input).not.toHaveProperty('fieldType');
    expect(input).not.toHaveProperty('settings');
    expect(input).not.toHaveProperty('valueFormat');
  });

  it('creates a custom character profile field from the profile fields screen', async () => {
    const { router, storyCodexCreateProfileField } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/profile-fields/character'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик уже есть.',
        },
      }),
      sessionsValue: [],
    });

    expect(
      await screen.findByRole('heading', { name: 'Поля профиля: Персонажи' }),
    ).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить поле' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/profile-fields/character/create',
      );
    });
    expect(
      await screen.findByRole('heading', { name: 'Создание поля: Персонажи' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Для пола')).toHaveValue('all');
    fireEvent.change(screen.getByRole('textbox', { name: 'Название поля' }), {
      target: { value: 'Боевой стиль' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Ключ поля' }), {
      target: { value: 'combat_style' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Описание поля' }), {
      target: { value: 'Короткие теги о том, как персонаж действует в конфликте.' },
    });
    fireEvent.change(screen.getByLabelText('Тип поля'), {
      target: { value: 'select' },
    });
    fireEvent.change(screen.getByLabelText('Формат значения'), {
      target: { value: 'enum_one' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Варианты выбора' }), {
      target: { value: 'Фехтование\nМагия' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Создать поле профиля' }));

    await waitFor(() => {
      expect(storyCodexCreateProfileField).toHaveBeenCalledWith({
        // Privacy-by-default (4453e296): новое поле создаётся приватным, автор открывает явно.
        defaultVisibility: 'private',
        description: 'Короткие теги о том, как персонаж действует в конфликте.',
        fieldType: 'select',
        genderScope: 'all',
        includeInContext: true,
        isEnabled: true,
        isRequired: false,
        key: 'combat_style',
        kindId: 'character',
        label: 'Боевой стиль',
        projectId: 'project-1',
        promptHint: '',
        settings: { options: ['Фехтование', 'Магия'] },
        valueFormat: 'enum_one',
      });
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/profile-fields/character',
      );
    });
    expect(await screen.findByText('Боевой стиль')).toBeInTheDocument();
    expect(screen.getByText('combat_style')).toBeInTheDocument();
  });

  it('saves the story draft from its own screen', async () => {
    const { projectsUpdateStoryDraft } = await renderProjectRoute({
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

  it('does not create a generic session for a roleplay project', async () => {
    const { router, sessionsCreate, storyScenesCreate } = await renderProjectRoute({
      projectValue: project({ type: 'roleplay' }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Создать сессию' }));

    expect(await screen.findByText('Не удалось обновить сессию.')).toBeInTheDocument();
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(storyScenesCreate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('renames a session through the shared modal flow and refreshes the row', async () => {
    const { sessionsUpdate } = await renderProjectRoute();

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
    await renderProjectRoute({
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
    const { sessionsUpdate } = await renderProjectRoute({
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
    const { router, sessionsDelete } = await renderProjectRoute();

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
    await renderProjectRoute({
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
    const view = await renderProjectRoute({
      projectsGet: async () => loadingProject.promise,
      sessionsList: async () => loadingSessions.promise,
    });

    const loadingSection = (await screen.findByText('Загружаем проект...')).closest('section');

    expect(loadingSection).not.toHaveAttribute('aria-labelledby', 'project-title');
    view.unmount();

    await renderProjectRoute({ projectValue: null });

    await screen.findByText('Не удалось загрузить проект.');

    const errorSection = screen.getByText('Не удалось загрузить проект.').closest('section');

    expect(errorSection).not.toHaveAttribute('aria-labelledby', 'project-title');
  });
});
