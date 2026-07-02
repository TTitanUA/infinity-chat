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
type StoryCharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type StoryCharacterAgentDto = IpcResponse<'storyCharacterAgents:update'>;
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
    visibility: 'assistant-visible',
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

function storyCharacterAgent(overrides: Partial<StoryCharacterAgent> = {}): StoryCharacterAgent {
  return {
    boundaries: [],
    characterName: 'Максим',
    characterSummary: '12 лет, прячет обиду за иронией.',
    createdAt: null,
    displayName: 'Максим',
    enabled: false,
    entityId: 'character-maxim',
    refSlug: 'CH_MAKSIM_1',
    goals: [],
    id: null,
    projectId: 'project-1',
    updatedAt: null,
    ...overrides,
  };
}

function storyCharacterAgentDto(
  overrides: Partial<StoryCharacterAgentDto> = {},
): StoryCharacterAgentDto {
  return {
    ...storyCharacterAgent(),
    id: 'agent-maxim',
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
  storyCharacterAgentsValue = [],
  storyCharacterAgentsList: storyCharacterAgentsListOverride,
  storyCharacterAgentsUpdate: storyCharacterAgentsUpdateOverride,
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
      id: 'field-relations-summary',
      key: 'relations_summary',
      label: 'Связи',
      storagePath: 'attributes.relations_summary',
      sortOrder: 170,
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
  // Ф2: дефолтный вид корня story-хаба теперь дашборд, а не канвас. Существующий массив тестов
  // проверяет канвас напрямую — по умолчанию хелпер эмулирует клик по кнопке «Карта» сразу после
  // рендера (если она есть), чтобы не переписывать каждый it. Передай 'dashboard', чтобы явно
  // остаться на дашборде (для тестов самого дашборда) — тогда клика не будет.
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
  readonly storyCharacterAgentsValue?: readonly StoryCharacterAgent[];
  readonly storyCharacterAgentsList?: (
    input: IpcRequest<'storyCharacterAgents:list'>,
  ) => Promise<IpcResponse<'storyCharacterAgents:list'>>;
  readonly storyCharacterAgentsUpdate?: (
    input: IpcRequest<'storyCharacterAgents:update'>,
  ) => Promise<IpcResponse<'storyCharacterAgents:update'>>;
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
  let currentStoryAgents = [...storyCharacterAgentsValue];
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
          visibility: input.visibility ?? 'assistant-visible',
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
          ...('visibility' in input && input.visibility !== undefined
            ? { visibility: input.visibility }
            : {}),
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
  const storyCharacterAgentsList = vi.fn(
    storyCharacterAgentsListOverride ?? (async () => [...currentStoryAgents]),
  );
  const storyCharacterAgentsUpdate = vi.fn(
    storyCharacterAgentsUpdateOverride ??
      (async (input: IpcRequest<'storyCharacterAgents:update'>) => {
        const entity =
          currentStoryEntities.find((item) => item.id === input.entityId) ??
          storyCodexEntity({ id: input.entityId, projectId: input.projectId });
        const updated = storyCharacterAgentDto({
          boundaries: input.config.boundaries ?? [],
          characterName: entity.label,
          characterSummary: entity.summary,
          createdAt: '2026-05-18T08:00:00.000Z',
          displayName: input.config.displayName ?? '',
          enabled: input.config.enabled ?? false,
          entityId: input.entityId,
          goals: input.config.goals ?? [],
          id: 'agent-updated',
          projectId: input.projectId,
          updatedAt: '2026-05-18T08:00:00.000Z',
        });

        currentStoryAgents = currentStoryAgents.some((item) => item.entityId === input.entityId)
          ? currentStoryAgents.map((item) =>
              item.entityId === input.entityId
                ? storyCharacterAgent({
                    ...updated,
                  } as Partial<StoryCharacterAgent>)
                : item,
            )
          : [
              storyCharacterAgent({
                boundaries: updated.boundaries,
                characterName: updated.characterName,
                characterSummary: updated.characterSummary,
                createdAt: updated.createdAt,
                displayName: updated.displayName,
                enabled: updated.enabled,
                entityId: updated.entityId,
                goals: updated.goals,
                id: updated.id,
                projectId: updated.projectId,
                updatedAt: updated.updatedAt,
              }),
              ...currentStoryAgents,
            ];

        return updated;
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
        listEntities: storyCodexListEntities,
        listEntityKinds: vi.fn(async () => []),
        listEntityPerspectives: vi.fn(async () => []),
        listEvents: vi.fn(async () => []),
        listProfileFields: storyCodexListProfileFields,
        listRelations: storyCodexListRelations,
        listRelationHistory: vi.fn(async () => []),
        updateEntity: storyCodexUpdateEntity,
        updateEvent: vi.fn(),
        updateProfileField: storyCodexUpdateProfileField,
        updateRelation: storyCodexUpdateRelation,
      },
      storyCharacterAgents: {
        list: storyCharacterAgentsList,
        update: storyCharacterAgentsUpdate,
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
    storyCharacterAgentsList,
    storyCharacterAgentsUpdate,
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

function collectStoryHubToolPromptTexts({
  chatRuntimeSendMessage,
  sessionsUpdate,
}: Pick<
  ReturnType<typeof renderProjectRoute>,
  'chatRuntimeSendMessage' | 'sessionsUpdate'
>): readonly string[] {
  return [
    ...sessionsUpdate.mock.calls.map(([input]) => input.settings.prompts?.systemPrompt ?? ''),
    ...chatRuntimeSendMessage.mock.calls.map(([input]) => input.content),
  ].filter((text) => text.length > 0);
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
    // без ремаунта hubView остаётся на дефолтном 'dashboard' (Ф2), поэтому «Карта» открывается вручную.
    fireEvent.click(await screen.findByRole('button', { name: 'Карта' }));
    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть черновик' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть параметры истории' })).toBeInTheDocument();
    expect(screen.queryByText('Черновик пока пустой.')).not.toBeInTheDocument();
  });

  it('renders the configured Story Hub as a full canvas map with layer controls', async () => {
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

    await renderProjectRoute({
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
      within(hubSummary).getByRole('button', { name: 'Открыть слой: Канон' }),
    ).toBeInTheDocument();
    expect(
      within(hubSummary).getByRole('button', { name: 'Открыть слой: Сцены' }),
    ).toBeInTheDocument();
    const characterLayerButton = screen.getByRole('button', { name: 'Показать слой персонажей' });
    const groupLayerButton = screen.getByRole('button', { name: 'Показать слой групп' });

    expect(characterLayerButton).toHaveAttribute('aria-pressed', 'true');
    expect(characterLayerButton.querySelector('svg')).toHaveClass('lucide-user');
    expect(groupLayerButton.querySelector('svg')).toHaveClass('lucide-users');
    expect(screen.getByRole('button', { name: 'Показать слой локаций' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать слой канона' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Показать слой связей' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать слой сцен' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть черновик' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть параметры истории' })).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-characters')).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-locations')).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-canon')).toBeInTheDocument();
    expect(screen.getByTestId('story-hub-group-scenes')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Ника' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Персонажи' })).getByText('1'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Локации' })).getByText('1'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Канон' })).getByText('1'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Сцены' })).getByText('0'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Дом у маяка' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Правило памяти' })).toBeInTheDocument();
    expect(await screen.findByText('ключевая локация')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Максим' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Алина' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Деревня' })).not.toBeInTheDocument();
    expect(screen.queryByText('Брат и сестра')).not.toBeInTheDocument();
  });

  it('does not render demo Story Hub nodes for an empty real codex', async () => {
    await renderProjectRoute({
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Персонажи' })).getByText('0'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Локации' })).getByText('0'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Канон' })).getByText('0'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Открыть слой: Сцены' })).getByText('0'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Максим' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Алина' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Деревня' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Черновик' })).not.toBeInTheDocument();
    expect(screen.queryByText('Брат и сестра')).not.toBeInTheDocument();
  });

  it('keeps expanded Story Hub groups separated when layers contain many nodes', async () => {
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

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
    const charactersBox = readGroupBox('characters');
    const groupsBox = readGroupBox('groups');
    const locationsBox = readGroupBox('locations');
    const scenesBox = readGroupBox('scenes');

    expect(charactersBox.x - groupsBox.right).toBeGreaterThanOrEqual(220);
    expect(groupsBox.y).toBe(charactersBox.y);
    expect(locationsBox.x - charactersBox.right).toBeGreaterThanOrEqual(220);
    expect(
      scenesBox.y - Math.max(charactersBox.bottom, locationsBox.bottom),
    ).toBeGreaterThanOrEqual(240);
  });

  it('restores saved Story Hub canvas group and node positions', async () => {
    const nika = storyCodexEntity({
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });

    await renderProjectRoute({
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    const charactersGroup = screen.getByTestId('story-hub-group-characters');
    const nikaNode = await screen.findByRole('button', { name: 'Ника' });

    expect(charactersGroup).toHaveAttribute('data-map-x', '420');
    expect(charactersGroup).toHaveAttribute('data-map-y', '640');
    expect(charactersGroup).toHaveAttribute('data-map-width', '860');
    expect(charactersGroup).toHaveAttribute('data-map-height', '620');
    expect(nikaNode).toHaveAttribute('data-map-x', '180');
    expect(nikaNode).toHaveAttribute('data-map-y', '140');
  });

  it('centers and zooms the Story Hub canvas on the selected layer group', async () => {
    const nika = storyCodexEntity({
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });
    const lighthouse = storyCodexEntity({
      id: 'location-lighthouse-house',
      kindId: 'location',
      label: 'Дом у маяка',
      summary: 'точка летних каникул и семейных тайн.',
    });

    await renderProjectRoute({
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
      storyCodexEntitiesValue: [nika, lighthouse],
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    const canvas = screen.getByTestId('story-hub-flow-canvas');
    const readViewportTransform = () =>
      canvas.querySelector('.react-flow__viewport')?.getAttribute('style') ?? '';

    await waitFor(() => {
      expect(readViewportTransform()).toContain('transform');
    });
    const initialTransform = readViewportTransform();

    fireEvent.click(screen.getByRole('button', { name: 'Показать слой локаций' }));

    await waitFor(() => {
      expect(screen.getByTestId('story-hub-group-locations')).toHaveAttribute(
        'data-active-layer',
        'true',
      );
      expect(readViewportTransform()).not.toBe(initialTransform);
    });
  });

  it('opens project settings from the configured Story Hub', async () => {
    await renderProjectRoute({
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

    fireEvent.click(screen.getByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    const titleInput = await within(dialog).findByRole('textbox', { name: 'Название проекта' });

    expect(titleInput).toHaveValue('Тихий город');
    expect(within(dialog).getByRole('checkbox', { name: 'NSFW' })).not.toBeChecked();
    expect(within(dialog).getByRole('tab', { name: 'Провайдер' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'Модель' })).toBeInTheDocument();
  });

  it('opens layer-level tools from the Story Hub canvas toolbar', async () => {
    await renderProjectRoute({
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

    expect(
      within(assistantSidebar).getByRole('heading', { name: 'Персонажи' }),
    ).toBeInTheDocument();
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

  it('opens active layer profile field settings from the Story Hub tools', async () => {
    const { router } = await renderProjectRoute({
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

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Настроить поля персонажей',
      }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/profile-fields/character',
      );
    });
    expect(
      await screen.findByRole('heading', { name: 'Поля профиля: Персонажи' }),
    ).toBeInTheDocument();
  });

  it('opens canon profile fields and creates a canon fact from the Story Hub layer tools', async () => {
    const { router, storyCodexCreateEntity } = await renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Родители не едут в деревню, а старый секрет считается каноном.',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть слой: Канон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Настроить поля канона',
      }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/profile-fields/rule');
    });
    expect(await screen.findByRole('heading', { name: 'Поля профиля: Канон' })).toBeInTheDocument();

    await router.navigate({ to: '/projects/project-1' });
    // Возврат на корень хаба размонтирует StoryProjectHub и монтирует заново — hubView сбрасывается
    // на дефолтный 'dashboard' (Ф2), поэтому «Карта» нужно открыть повторно.
    fireEvent.click(await screen.findByRole('button', { name: 'Карта' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть слой: Канон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать факт канона',
      }),
    );

    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledWith({
        attributes: {
          name: 'Новый факт',
        },
        kindId: 'rule',
        label: 'Новый факт',
        projectId: 'project-1',
        summary: '',
        visibility: 'assistant-visible',
      });
    });
    expect(await screen.findByRole('button', { name: 'Новый факт' })).toBeInTheDocument();
  });

  it('shows story lines as a real Story Hub layer with quest profile tools', async () => {
    const mainLine = storyCodexEntity({
      attributes: {
        dramatic_question: 'Смогут ли Максим и Алина снова стать близкими?',
        name: 'Примирение брата и сестры',
      },
      id: 'storyline-siblings',
      kindId: 'quest',
      label: 'Примирение брата и сестры',
      projectId: 'project-1',
      summary: 'Эмоциональная арка Максима и Алины.',
    });
    const { router, storyCodexCreateEntity } = await renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Максим и Алина едут в деревню и пытаются понять, можно ли им помириться.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [mainLine],
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать слой линий истории' })).toBeInTheDocument();

    const storylineNode = await screen.findByRole('button', { name: 'Примирение брата и сестры' });
    expect(storylineNode).toHaveAttribute('data-active-layer', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Показать слой линий истории' }));
    expect(screen.getByRole('button', { name: 'Показать слой линий истории' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Примирение брата и сестры' })).toHaveAttribute(
      'data-active-layer',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Примирение брата и сестры' }));
    fireEvent.click(
      within(await screen.findByRole('complementary', { name: 'Быстрый просмотр ноды' })).getByRole(
        'button',
        { name: 'Открыть экран линии истории' },
      ),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/storylines/storyline-siblings',
      );
    });

    await router.navigate({ to: '/projects/project-1' });
    // Возврат на корень хаба размонтирует StoryProjectHub и монтирует заново — hubView сбрасывается
    // на дефолтный 'dashboard' (Ф2), поэтому «Карта» нужно открыть повторно.
    fireEvent.click(await screen.findByRole('button', { name: 'Карта' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Показать слой линий истории' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Настроить поля линий истории',
      }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/profile-fields/quest');
    });
    expect(
      await screen.findByRole('heading', { name: 'Поля профиля: Линии истории' }),
    ).toBeInTheDocument();

    await router.navigate({ to: '/projects/project-1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Карта' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Показать слой линий истории' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать линию истории',
      }),
    );

    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledWith({
        attributes: {
          name: 'Новая линия',
        },
        kindId: 'quest',
        label: 'Новая линия',
        projectId: 'project-1',
        summary: '',
        visibility: 'assistant-visible',
      });
    });
  });

  it('opens a dedicated storyline editor and saves a real quest codex entity', async () => {
    const storyline = storyCodexEntity({
      attributes: {
        beats: 'поездка в деревню; первое столкновение; общий выбор у реки',
        dramatic_question: 'Смогут ли Максим и Алина снова доверять друг другу?',
        engine: 'обида Максима; попытка Алины вернуть тепло',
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
      initialEntries: ['/projects/project-1/story/storylines/storyline-siblings'],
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
        }),
        storyProfileField({
          id: 'storyline-engine',
          key: 'engine',
          kindId: 'quest',
          label: 'Движок',
          storagePath: 'attributes.engine',
          sortOrder: 40,
          valueFormat: 'compact_tags',
        }),
        storyProfileField({
          id: 'storyline-beats',
          key: 'beats',
          kindId: 'quest',
          label: 'Биты',
          storagePath: 'attributes.beats',
          sortOrder: 70,
          valueFormat: 'compact_tags',
        }),
      ],
    });

    expect(
      await screen.findByRole('heading', { name: 'Примирение брата и сестры' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Зачем нужна линия истории')).toBeInTheDocument();
    expect(screen.getByText(/Линия истории держит долгую драматическую нить/i)).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'dramatic_question' }), {
      target: { value: 'Смогут ли брат и сестра вернуть доверие?' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'beats' }), {
      target: { value: 'поездка; ссора; совместная тайна; выбор у реки' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить линию истории' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'storyline-siblings',
        label: 'Примирение брата и сестры',
        summary: 'Главная эмоциональная линия летней истории.',
        visibility: 'assistant-visible',
        attributes: expect.objectContaining({
          beats: 'поездка; ссора; совместная тайна; выбор у реки',
          dramatic_question: 'Смогут ли брат и сестра вернуть доверие?',
          engine: 'обида Максима; попытка Алины вернуть тепло',
          name: 'Примирение брата и сестры',
          related_entities: 'Максим; Алина; Дом бабушки',
          sourceNodeId: 'storyline-siblings',
          state: 'активна',
          storyLineProfileVersion: 2,
        }),
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Настроить поля профиля' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/profile-fields/quest');
    });
  });

  it('archives a storyline from the dedicated storyline editor after confirmation', async () => {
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
      initialEntries: ['/projects/project-1/story/storylines/storyline-siblings'],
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
    fireEvent.click(screen.getByRole('button', { name: 'Вывести линию истории из игры' }));

    const dialog = await screen.findByRole('dialog', { name: 'Вывести линию истории из игры?' });

    expect(within(dialog).getByText('Примирение брата и сестры')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вывести из игры' }));

    await waitFor(() => {
      expect(storyCodexArchiveEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'storyline-siblings',
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('creates a character entity from the Story Hub layer tools', async () => {
    const { storyCodexCreateEntity } = await renderProjectRoute({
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

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать персонажа',
      }),
    );

    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledWith({
        attributes: {
          name: 'Новый персонаж',
        },
        kindId: 'character',
        label: 'Новый персонаж',
        projectId: 'project-1',
        summary: '',
        visibility: 'assistant-visible',
      });
    });
    expect(await screen.findByRole('button', { name: 'Новый персонаж' })).toBeInTheDocument();
  });

  it('extracts draft characters through a multi-pass AI pipeline before creating selected entities', async () => {
    let createdIndex = 0;
    const storyCodexCreateEntity = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createEntity'>,
      ): Promise<IpcResponse<'storyCodex:createEntity'>> => {
        createdIndex += 1;

        return storyCodexEntity({
          attributes: input.attributes ?? {},
          id: `generated-character-${createdIndex}`,
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          summary: input.summary,
          visibility: input.visibility,
        });
      },
    );
    let sendIndex = 0;

    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: [
              '# Персонажи',
              '**Алиса** — 14 лет, старшая сестра и отличница.',
              '**Марк** — 12 лет, младший брат, скрывает обиду.',
              '**Бабушка и Дедушка** — хранители дома.',
            ].join('\n'),
          },
        }),
        sessionsValue: [],
        chatRuntimeSendMessage: async (input) => {
          sendIndex += 1;
          const contentByStep = [
            [
              'Возможные персонажи:',
              '',
              '- Алочка',
              '  Почему это персонаж: старшая сестра Максима, отдельный участник конфликта.',
              '  Основание: в тексте указана Алиса, 14 лет, старшая сестра и отличница.',
              '  Спорность: имя надо проверить по черновику.',
              '',
              '- Марк',
              '  Почему это персонаж: младший брат, отдельный POV-кандидат.',
              '  Основание: **Марк** — 12 лет, младший брат, скрывает обиду.',
              '',
              '- Бабушка и Дедушка',
              '  Почему это персонажи: хранители дома, но запись содержит двух людей.',
              '  Основание: **Бабушка и Дедушка** — хранители дома.',
            ].join('\n'),
            JSON.stringify({
              tool: 'characters.validate_candidates',
              summary: 'Проверил кандидатов, вернул точные имена из черновика и разделил группу.',
              candidates: [
                {
                  name: 'Алиса',
                  label: 'Алиса',
                  evidence: '**Алиса** — 14 лет, старшая сестра и отличница.',
                },
                {
                  name: 'Марк',
                  label: 'Марк',
                  evidence: '**Марк** — 12 лет, младший брат, скрывает обиду.',
                },
                {
                  name: 'Бабушка',
                  label: 'Бабушка',
                  evidence: '**Бабушка и Дедушка** — хранители дома.',
                },
                {
                  name: 'Дедушка',
                  label: 'Дедушка',
                  evidence: '**Бабушка и Дедушка** — хранители дома.',
                },
              ],
            }),
            'Алиса - старшая сестра, отличница, внешне собранная, но внутри тревожная. У нее карие глаза, темные волосы до плеч и аккуратная школьная одежда.',
            JSON.stringify({
              tool: 'characters.normalize_profile',
              summary: 'Сформирована карточка Алисы.',
              character: {
                name: 'Алиса',
                label: 'Алиса',
                summary: '14 лет, старшая сестра и отличница.',
                age: '14 лет',
                gender: 'Женщина',
                appearance: 'карие глаза; темные волосы до плеч; тонкие черты лица',
                clothing: 'аккуратная светлая блузка; темная юбка',
                role: 'старшая сестра; отличница',
                personality: 'старательная; тревожная; ответственная',
              },
            }),
            'Бабушка - хозяйка дома, теплая и внимательная, но явно знает больше, чем говорит.',
            JSON.stringify({
              tool: 'characters.normalize_profile',
              summary: 'Сформирована карточка Бабушки.',
              character: {
                name: 'Бабушка',
                label: 'Бабушка',
                summary: 'Хозяйка дома и хранительница семейного тепла.',
                age: 'пожилая',
                gender: 'Женщина',
                appearance: 'седые волосы собраны в пучок; мягкие морщины; теплый взгляд',
                clothing: 'домашний фартук; шерстяная кофта',
                role: 'хозяйка дома; хранительница семейной памяти',
                personality: 'заботливая; наблюдательная; скрытная',
              },
            }),
          ];

          return {
            assistantMessage: message({
              content: contentByStep[sendIndex - 1] ?? '{}',
              id: `assistant-character-pipeline-${sendIndex}`,
              orderIndex: sendIndex,
              role: 'assistant',
              sessionId: input.sessionId,
            }),
            runId: `run-characters-${sendIndex}`,
            userMessage: message({
              content: input.content,
              id: `user-character-pipeline-${sendIndex}`,
              role: 'user',
              sessionId: input.sessionId,
            }),
          };
        },
        storyCodexCreateEntity,
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать персонажей из черновика',
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание персонажей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить Алиса')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Марк')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Бабушка')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Дедушка')).toBeChecked();
    expect(within(dialog).queryByText('Алочка')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Бабушка и Дедушка')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/уверенность/u)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText('Добавить Марк'));
    fireEvent.click(within(dialog).getByLabelText('Добавить Дедушка'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));

    expect(await within(dialog).findByText('Профилирование')).toBeInTheDocument();
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить карточку Алиса')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить карточку Бабушка')).toBeChecked();
    fireEvent.click(within(dialog).getByLabelText('Добавить карточку Бабушка'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-layer-characters',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI слой: персонажи',
        settings: expect.objectContaining({
          storyLayerAssistant: expect.objectContaining({
            kind: 'story-layer-characters',
            layerId: 'characters',
          }),
        }),
      }),
    );
    const candidateSearchPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('возможных персонажей')) ?? '';

    expect(candidateSearchPrompt).toMatch(/первый, черновой проход/iu);
    expect(candidateSearchPrompt).toMatch(/не возвращай JSON/iu);
    expect(candidateSearchPrompt).toMatch(/логике истории/iu);
    expect(candidateSearchPrompt).not.toContain('confidence');
    expect(candidateSearchPrompt).not.toContain('короткая UI-метка');
    expect(candidateSearchPrompt).toMatch(/не переименовывай/iu);
    const candidateValidationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('characters.validate_candidates')) ?? '';

    expect(candidateValidationPrompt).toMatch(/валидатор/iu);
    expect(candidateValidationPrompt).toMatch(/Текстовый результат первого прохода/iu);
    expect(candidateValidationPrompt).toMatch(/Алочка/iu);
    expect(candidateValidationPrompt).toMatch(/Бабушка и Дедушка/iu);
    expect(candidateValidationPrompt).toMatch(/не переименовывай/iu);
    expect(candidateValidationPrompt).not.toContain('confidence');
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('characters.normalize_profile'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Бабушка и Дедушка'),
        },
      },
    });
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Найди возможных персонажей'),
        projectId: 'project-1',
        sessionId: 'session-new',
        runtimeSettings: expect.objectContaining({
          temperature: 0.2,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.stringContaining('Провалидируй возможных персонажей'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.2,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        content: expect.stringContaining('Составь подробный профиль персонажа: Алиса'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.9,
          topP: 0.97,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        content: expect.stringContaining('Нормализуй профиль персонажа: Алиса'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.2,
        }),
      }),
    );
    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledTimes(1);
    });
    expect(storyCodexCreateEntity.mock.calls.map(([input]) => input.label)).toEqual(['Алиса']);
    expect(storyCodexCreateEntity).toHaveBeenCalledWith({
      attributes: expect.objectContaining({
        age: '14 лет',
        appearance: 'карие глаза; темные волосы до плеч; тонкие черты лица',
        name: 'Алиса',
      }),
      kindId: 'character',
      label: 'Алиса',
      projectId: 'project-1',
      summary: '14 лет, старшая сестра и отличница.',
      visibility: 'assistant-visible',
    });
    expect(await screen.findByRole('button', { name: 'Алиса' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Марк' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Бабушка' })).not.toBeInTheDocument();
    expect(screen.getByText('Создано персонажей: 1')).toBeInTheDocument();
  });

  it('extracts draft locations through a multi-pass AI pipeline before creating selected entities', async () => {
    let createdIndex = 0;
    const storyCodexCreateEntity = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createEntity'>,
      ): Promise<IpcResponse<'storyCodex:createEntity'>> => {
        createdIndex += 1;

        return storyCodexEntity({
          attributes: input.attributes ?? {},
          id: `generated-location-${createdIndex}`,
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          summary: input.summary,
          visibility: input.visibility,
        });
      },
    );
    let sendIndex = 0;

    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: [
              '# Места',
              'Дом бабушки и дедушки — деревянный дом с верандой, база летних каникул.',
              'Река — место встреч с местными детьми.',
              'Деревня и лес держат старый секрет.',
            ].join('\n'),
          },
        }),
        sessionsValue: [],
        storyCodexCreateEntity,
        storyProfileFieldsValue: [
          storyProfileField({
            id: 'location-label',
            key: 'label',
            kindId: 'location',
            label: 'Метка',
            storagePath: 'entity.label',
            isSystem: true,
            sortOrder: 10,
            valueFormat: 'free_text',
            fieldType: 'short_text',
          }),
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
            id: 'location-function',
            key: 'function',
            kindId: 'location',
            label: 'Функция',
            storagePath: 'attributes.function',
            sortOrder: 50,
            valueFormat: 'compact_tags',
          }),
        ],
        chatRuntimeSendMessage: async (input) => {
          sendIndex += 1;
          const contentByStep = [
            [
              'Возможные локации:',
              '',
              '- Усадьба бабушки и дедушки',
              '  Почему это локация: дом, где живут герои на каникулах.',
              '  Основание: Дом бабушки и дедушки — деревянный дом с верандой, база летних каникул.',
              '  Спорность: название надо проверить по черновику.',
              '',
              '- Река',
              '  Почему это локация: регулярное место встреч и сцен с местными детьми.',
              '  Основание: Река — место встреч с местными детьми.',
              '',
              '- Деревня и лес',
              '  Почему спорно: это два разных пространства, их нужно проверить и разделить.',
              '  Основание: Деревня и лес держат старый секрет.',
            ].join('\n'),
            JSON.stringify({
              tool: 'locations.validate_candidates',
              summary: 'Проверил кандидатов: вернул точное бытовое название дома и убрал агрегат.',
              candidates: [
                {
                  name: 'Дом бабушки и дедушки',
                  label: 'Дом бабушки и дедушки',
                  evidence:
                    'Дом бабушки и дедушки — деревянный дом с верандой, база летних каникул.',
                },
                {
                  name: 'Река',
                  label: 'Река',
                  evidence: 'Река — место встреч с местными детьми.',
                },
              ],
            }),
            'Дом бабушки и дедушки - деревянный дом с верандой, теплой кухней и следами старой деревенской жизни. Это база каникул и место, где взрослые что-то скрывают.',
            JSON.stringify({
              tool: 'locations.normalize_profile',
              summary: 'Сформирована карточка дома бабушки и дедушки.',
              location: {
                name: 'Дом бабушки и дедушки',
                label: 'Дом бабушки и дедушки',
                summary: 'Деревянный дом с верандой и база летних каникул.',
                type: 'дом; семейная база; деревенская локация',
                visual: 'старый деревянный дом; широкая веранда; занавески в окнах; заросший сад',
                atmosphere: 'уютное лето; скрытая тревога',
                function: 'стартовая база; место семейных разговоров',
              },
            }),
            'Река - открытое место встреч, где дети проверяют границы и узнают первые деревенские правила.',
            JSON.stringify({
              tool: 'locations.normalize_profile',
              summary: 'Сформирована карточка реки.',
              location: {
                name: 'Река',
                label: 'Река',
                summary: 'Место встреч с местными детьми.',
                type: 'природная точка; место встреч',
                visual: 'узкая река; каменистый берег; ивы над водой',
                atmosphere: 'летняя свобода; риск',
                function: 'точка знакомств; сцены выбора',
              },
            }),
          ];

          return {
            assistantMessage: message({
              content: contentByStep[sendIndex - 1] ?? '{}',
              id: `assistant-location-pipeline-${sendIndex}`,
              orderIndex: sendIndex,
              role: 'assistant',
              sessionId: input.sessionId,
            }),
            runId: `run-locations-${sendIndex}`,
            userMessage: message({
              content: input.content,
              id: `user-location-pipeline-${sendIndex}`,
              role: 'user',
              sessionId: input.sessionId,
            }),
          };
        },
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Показать слой локаций' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать локации из черновика',
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание локаций из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить Дом бабушки и дедушки')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Река')).toBeChecked();
    expect(within(dialog).queryByLabelText('Добавить Деревня и лес')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));

    expect(await within(dialog).findByText('Профилирование')).toBeInTheDocument();
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText('Добавить карточку Река'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-layer-locations',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI слой: локации',
        settings: expect.objectContaining({
          storyLayerAssistant: expect.objectContaining({
            kind: 'story-layer-locations',
            layerId: 'locations',
          }),
        }),
      }),
    );
    const candidateSearchPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('возможные локации')) ?? '';

    expect(candidateSearchPrompt).toMatch(/первый, черновой проход/iu);
    expect(candidateSearchPrompt).toMatch(/не возвращай JSON/iu);
    expect(candidateSearchPrompt).toMatch(/логике истории/iu);
    expect(candidateSearchPrompt).not.toContain('confidence');
    expect(candidateSearchPrompt).toMatch(/не переименовывай/iu);
    expect(candidateSearchPrompt).not.toContain(
      'Не возвращай кандидата, если name или label объединяют несколько мест',
    );
    expect(candidateSearchPrompt).toMatch(/Дом бабушки и дедушки[^.]+одной локацией/isu);
    expect(candidateSearchPrompt).toMatch(/Деревня и лес/iu);
    const candidateValidationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('locations.validate_candidates')) ?? '';

    expect(candidateValidationPrompt).toMatch(/валидатор/iu);
    expect(candidateValidationPrompt).toMatch(/Текстовый результат первого прохода/iu);
    expect(candidateValidationPrompt).toMatch(/Усадьба бабушки и дедушки/iu);
    expect(candidateValidationPrompt).toMatch(/Дом бабушки и дедушки[^.]+одна локация/isu);
    expect(candidateValidationPrompt).not.toContain('confidence');
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('locations.normalize_profile'),
        },
      },
    });
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Найди возможные локации'),
        projectId: 'project-1',
        sessionId: 'session-new',
        runtimeSettings: expect.objectContaining({
          temperature: 0.2,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.stringContaining('Провалидируй возможные локации'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.2,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        content: expect.stringContaining(
          'Составь подробный профиль локации: Дом бабушки и дедушки',
        ),
        runtimeSettings: expect.objectContaining({
          temperature: 0.9,
          topP: 0.97,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        content: expect.stringContaining('Нормализуй профиль локации: Дом бабушки и дедушки'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.2,
        }),
      }),
    );
    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledTimes(1);
    });
    expect(storyCodexCreateEntity).toHaveBeenCalledWith({
      attributes: expect.objectContaining({
        function: 'стартовая база; место семейных разговоров',
        name: 'Дом бабушки и дедушки',
        type: 'дом; семейная база; деревенская локация',
        visual: 'старый деревянный дом; широкая веранда; занавески в окнах; заросший сад',
      }),
      kindId: 'location',
      label: 'Дом бабушки и дедушки',
      projectId: 'project-1',
      summary: 'Деревянный дом с верандой и база летних каникул.',
      visibility: 'assistant-visible',
    });
    expect(
      await screen.findByRole('button', { name: 'Дом бабушки и дедушки' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Река' })).not.toBeInTheDocument();
    expect(screen.getByText('Создано локаций: 1')).toBeInTheDocument();
  });

  it('extracts draft groups through a multi-pass AI pipeline without renaming validated candidates', async () => {
    let createdIndex = 0;
    const storyCodexCreateEntity = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createEntity'>,
      ): Promise<IpcResponse<'storyCodex:createEntity'>> => {
        createdIndex += 1;

        return storyCodexEntity({
          attributes: input.attributes ?? {},
          id: `generated-group-${createdIndex}`,
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          summary: input.summary,
          visibility: input.visibility,
        });
      },
    );
    let sendIndex = 0;

    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: [
              '# Группы',
              'Семья Максимовых держится вместе, но спорит из-за старой тайны.',
              'Компания деревенских ребят помогает Максиму освоиться летом.',
              'Максим и Алина часто ссорятся как брат и сестра.',
            ].join('\n'),
          },
        }),
        sessionsValue: [],
        storyCodexCreateEntity,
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
            id: 'group-dynamics',
            key: 'dynamics',
            kindId: 'faction',
            label: 'Динамика',
            storagePath: 'attributes.dynamics',
            sortOrder: 50,
            valueFormat: 'compact_tags',
          }),
          storyProfileField({
            id: 'group-conflicts',
            key: 'conflicts',
            kindId: 'faction',
            label: 'Конфликты',
            storagePath: 'attributes.conflicts',
            sortOrder: 60,
            valueFormat: 'compact_tags',
          }),
        ],
        chatRuntimeSendMessage: async (input) => {
          sendIndex += 1;
          const contentByStep = [
            [
              'Возможные социальные группы:',
              '',
              '- Семейный круг Максимовых',
              '  Почему это группа: семья действует как устойчивый коллектив вокруг старой тайны.',
              '  Основание: Семья Максимовых держится вместе, но спорит из-за старой тайны.',
              '',
              '- Максим и Алина',
              '  Почему спорно: это брат и сестра, скорее relation, чем отдельная группа.',
              '  Основание: Максим и Алина часто ссорятся как брат и сестра.',
              '',
              '- Компания деревенских ребят',
              '  Почему это группа: местные дети помогают Максиму освоиться летом.',
              '  Основание: Компания деревенских ребят помогает Максиму освоиться летом.',
            ].join('\n'),
            JSON.stringify({
              tool: 'groups.validate_candidates',
              summary: 'Проверил группы и вернул точные названия из черновика.',
              candidates: [
                {
                  name: 'Семья Максимовых',
                  label: 'Семья Максимовых',
                  evidence: 'Семья Максимовых держится вместе, но спорит из-за старой тайны.',
                },
                {
                  name: 'Компания деревенских ребят',
                  label: 'Компания деревенских ребят',
                  evidence: 'Компания деревенских ребят помогает Максиму освоиться летом.',
                },
              ],
            }),
            'Семья Максимовых - семейный круг, где забота смешана со скрытым давлением и старой тайной.',
            JSON.stringify({
              tool: 'groups.normalize_profile',
              summary: 'Сформирована карточка семьи.',
              group: {
                name: 'Семейный круг',
                label: 'Семейный круг',
                sourceNodeId: 'model-renamed-source',
                summary: 'Семья вокруг летней тайны.',
                type: 'семья; домашний круг',
                members_summary: 'Максим; Алина; взрослые родственники',
                dynamics: 'забота; скрытое давление; старшая тайна',
                conflicts: 'споры Максима и Алины; взрослые недоговаривают',
              },
            }),
          ];

          return {
            assistantMessage: message({
              content: contentByStep[sendIndex - 1] ?? '{}',
              id: `assistant-group-pipeline-${sendIndex}`,
              orderIndex: sendIndex,
              role: 'assistant',
              sessionId: input.sessionId,
            }),
            runId: `run-groups-${sendIndex}`,
            userMessage: message({
              content: input.content,
              id: `user-group-pipeline-${sendIndex}`,
              role: 'user',
              sessionId: input.sessionId,
            }),
          };
        },
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть слой: Группы' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать группы из черновика',
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание групп из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить Семья Максимовых')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Компания деревенских ребят')).toBeChecked();
    expect(within(dialog).queryByText('Семейный круг Максимовых')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Максим и Алина')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText('Добавить Компания деревенских ребят'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));

    expect(await within(dialog).findByText('Профилирование')).toBeInTheDocument();
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить карточку Семья Максимовых')).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-layer-groups',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI слой: группы',
        settings: expect.objectContaining({
          storyLayerAssistant: expect.objectContaining({
            kind: 'story-layer-groups',
            layerId: 'groups',
          }),
        }),
      }),
    );
    const candidateSearchPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('социальные группы людей')) ?? '';

    expect(candidateSearchPrompt).toMatch(/первый, черновой проход/iu);
    expect(candidateSearchPrompt).toMatch(/не возвращай JSON/iu);
    expect(candidateSearchPrompt).toMatch(/логике истории/iu);
    const candidateValidationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('groups.validate_candidates')) ?? '';

    expect(candidateValidationPrompt).toMatch(/Семейный круг Максимовых/iu);
    expect(candidateValidationPrompt).toMatch(/Текстовый результат первого прохода/iu);
    expect(candidateValidationPrompt).toMatch(/label должен совпадать с name/iu);
    const normalizationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('groups.normalize_profile')) ?? '';

    expect(normalizationPrompt).toMatch(/name и label должны быть ровно "Семья Максимовых"/iu);
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Найди возможные социальные группы'),
        projectId: 'project-1',
        sessionId: 'session-new',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.stringContaining('Провалидируй возможные группы'),
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        content: expect.stringContaining('Составь подробный профиль группы: Семья Максимовых'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.9,
          topP: 0.97,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        content: expect.stringContaining('Нормализуй профиль группы: Семья Максимовых'),
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledTimes(1);
    });
    expect(storyCodexCreateEntity).toHaveBeenCalledWith({
      attributes: expect.objectContaining({
        conflicts: 'споры Максима и Алины; взрослые недоговаривают',
        dynamics: 'забота; скрытое давление; старшая тайна',
        members_summary: 'Максим; Алина; взрослые родственники',
        name: 'Семья Максимовых',
        sourceNodeId: expect.stringMatching(/^candidate-0-/u),
        storyGroupProfileVersion: 1,
        type: 'семья; домашний круг',
      }),
      kindId: 'faction',
      label: 'Семья Максимовых',
      projectId: 'project-1',
      summary: 'Семья вокруг летней тайны.',
      visibility: 'assistant-visible',
    });
    expect(await screen.findByRole('button', { name: 'Семья Максимовых' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Семейный круг' })).not.toBeInTheDocument();
    expect(screen.getByText('Создано групп: 1')).toBeInTheDocument();
  });

  it('extracts draft canon facts through a multi-pass AI pipeline before creating selected facts', async () => {
    let createdIndex = 0;
    const storyCodexCreateEntity = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createEntity'>,
      ): Promise<IpcResponse<'storyCodex:createEntity'>> => {
        createdIndex += 1;

        return storyCodexEntity({
          attributes: input.attributes ?? {},
          id: `generated-canon-${createdIndex}`,
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          summary: input.summary,
          visibility: input.visibility,
        });
      },
    );
    let sendIndex = 0;
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      summary: '12 лет. Протагонист.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      summary: '14 лет. Старшая сестра Максима.',
    });
    const uncleVanya = storyCodexEntity({
      attributes: { name: 'Дядя Ваня' },
      id: 'character-uncle-vanya',
      kindId: 'character',
      label: 'Дядя Ваня',
      projectId: 'project-1',
      summary: 'Владелец магазина.',
    });
    const elder = storyCodexEntity({
      attributes: { name: 'Староста' },
      id: 'character-elder',
      kindId: 'character',
      label: 'Староста',
      projectId: 'project-1',
      summary: 'Глава деревни.',
    });

    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: [
              '# Канон',
              'Родители Максима и Алисы в деревню не едут.',
              'В деревне есть старый секрет, о котором знают только коренные жители.',
              'Финал пока не решен.',
            ].join('\n'),
          },
        }),
        sessionsValue: [],
        storyCodexEntitiesValue: [maxim, alina, uncleVanya, elder],
        storyCodexCreateEntity,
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
            sortOrder: 30,
            valueFormat: 'free_text',
            fieldType: 'short_text',
          }),
          storyProfileField({
            id: 'canon-status',
            key: 'status',
            kindId: 'rule',
            label: 'Статус',
            storagePath: 'attributes.status',
            sortOrder: 40,
            valueFormat: 'enum_one',
            fieldType: 'select',
          }),
          storyProfileField({
            id: 'canon-scope',
            key: 'scope',
            kindId: 'rule',
            label: 'Область',
            storagePath: 'attributes.scope',
            sortOrder: 50,
            valueFormat: 'compact_tags',
          }),
          storyProfileField({
            id: 'canon-implications',
            key: 'implications',
            kindId: 'rule',
            label: 'Последствия',
            storagePath: 'attributes.implications',
            sortOrder: 60,
            valueFormat: 'compact_tags',
          }),
        ],
        chatRuntimeSendMessage: async (input) => {
          sendIndex += 1;
          const contentByStep = [
            [
              'Возможные факты канона:',
              '',
              '- Родители не едут в деревню',
              '  Почему это факт: ограничивает состав персонажей и стартовые условия.',
              '  Основание: Родители Максима и Алисы в деревню не едут.',
              '',
              '- Максим',
              '  Почему спорно: это персонаж, а не факт канона.',
              '  Основание: Максим (12 лет).',
              '',
              '- Алина',
              '  Почему спорно: это персонаж, а не факт канона.',
              '  Основание: Алина (14 лет).',
              '',
              '- Старый секрет деревни',
              '  Почему это факт: фиксирует скрытую основу конфликта и будущих сцен.',
              '  Основание: В деревне есть старый секрет, о котором знают только коренные жители.',
              '',
              '- Финал не решен',
              '  Почему спорно: это не канон, а открытый вопрос.',
            ].join('\n'),
            JSON.stringify({
              tool: 'canon.validate_candidates',
              summary: 'Проверил факты и убрал открытый вопрос.',
              candidates: [
                {
                  name: 'Максим',
                  label: 'Максим',
                  evidence: 'Максим (12 лет). Протагонист.',
                },
                {
                  name: 'Алина',
                  label: 'Алина',
                  evidence: 'Алина (14 лет). Старшая сестра Максима.',
                },
                {
                  name: 'Дядя Ваня',
                  label: 'Дядя Ваня',
                  evidence: 'Дядя Ваня — владелец местного магазина.',
                },
                {
                  name: 'Староста',
                  label: 'Староста',
                  evidence: 'Староста — глава деревни.',
                },
                {
                  name: 'Родители не едут в деревню',
                  label: 'Родители не едут в деревню',
                  evidence: 'Родители Максима и Алисы в деревню не едут.',
                },
                {
                  name: 'Старый секрет деревни',
                  label: 'Старый секрет деревни',
                  evidence: 'В деревне есть старый секрет, о котором знают только коренные жители.',
                },
              ],
            }),
            'Родители Максима и Алисы остаются в городе. Этот факт задает самостоятельность детей в деревне и объясняет, почему бытовые решения ложатся на них и старших родственников.',
            JSON.stringify({
              tool: 'canon.normalize_profile',
              summary: 'Факт о родителях закреплен как стартовое условие.',
              fact: {
                name: 'Родители остаются в городе',
                label: 'Родители остаются в городе',
                sourceNodeId: 'model-renamed-source',
                summary: 'Родители не едут в деревню.',
                fact: 'Родители Максима и Алисы не едут в деревню и остаются в городе.',
                status: 'принято',
                scope: 'стартовые условия; семья; деревня',
                implications: 'дети свободнее действуют; дедушка и бабушка отвечают за быт',
              },
            }),
          ];

          return {
            assistantMessage: message({
              content: contentByStep[sendIndex - 1] ?? '{}',
              id: `assistant-canon-pipeline-${sendIndex}`,
              orderIndex: sendIndex,
              role: 'assistant',
              sessionId: input.sessionId,
            }),
            runId: `run-canon-${sendIndex}`,
            userMessage: message({
              content: input.content,
              id: `user-canon-pipeline-${sendIndex}`,
              role: 'user',
              sessionId: input.sessionId,
            }),
          };
        },
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть слой: Канон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать факты канона из черновика',
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание фактов канона из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить Родители не едут в деревню')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Старый секрет деревни')).toBeChecked();
    expect(within(dialog).queryByText('Максим')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Алина')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Дядя Ваня')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Староста')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Финал не решен')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText('Добавить Старый секрет деревни'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));

    expect(await within(dialog).findByText('Профилирование')).toBeInTheDocument();
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText('Добавить карточку Родители не едут в деревню'),
    ).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-layer-canon',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI слой: канон',
        settings: expect.objectContaining({
          storyLayerAssistant: expect.objectContaining({
            kind: 'story-layer-canon',
            layerId: 'canon',
          }),
        }),
      }),
    );
    const candidateSearchPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('факты канона')) ?? '';

    expect(candidateSearchPrompt).toMatch(/первый, черновой проход/iu);
    expect(candidateSearchPrompt).toMatch(/не возвращай JSON/iu);
    expect(candidateSearchPrompt).toMatch(/логике истории/iu);
    expect(candidateSearchPrompt).toMatch(/не является слоем персонажей/iu);
    expect(candidateSearchPrompt).toMatch(/Не возвращай имена персонажей/iu);
    expect(candidateSearchPrompt).toMatch(/Отношение родителей к детям/iu);
    const candidateValidationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('canon.validate_candidates')) ?? '';

    expect(candidateValidationPrompt).toMatch(/валидатор/iu);
    expect(candidateValidationPrompt).toMatch(/Текстовый результат первого прохода/iu);
    expect(candidateValidationPrompt).toMatch(/Финал не решен/iu);
    expect(candidateValidationPrompt).toMatch(
      /отношения и динамика между персонажами не являются каноном/iu,
    );
    const normalizationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('canon.normalize_profile')) ?? '';

    expect(normalizationPrompt).toMatch(
      /name и label должны быть ровно "Родители не едут в деревню"/iu,
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Найди возможные факты канона'),
        projectId: 'project-1',
        sessionId: 'session-new',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.stringContaining('Провалидируй возможные факты канона'),
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        content: expect.stringContaining(
          'Составь подробный профиль факта канона: Родители не едут в деревню',
        ),
        runtimeSettings: expect.objectContaining({
          temperature: 0.9,
          topP: 0.97,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        content: expect.stringContaining(
          'Нормализуй профиль факта канона: Родители не едут в деревню',
        ),
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledTimes(1);
    });
    expect(storyCodexCreateEntity).toHaveBeenCalledWith({
      attributes: expect.objectContaining({
        fact: 'Родители Максима и Алисы не едут в деревню и остаются в городе.',
        implications: 'дети свободнее действуют; дедушка и бабушка отвечают за быт',
        name: 'Родители не едут в деревню',
        scope: 'стартовые условия; семья; деревня',
        sourceNodeId: expect.stringMatching(/^candidate-\d+-/u),
        status: 'принято',
        storyCanonProfileVersion: 1,
      }),
      kindId: 'rule',
      label: 'Родители не едут в деревню',
      projectId: 'project-1',
      summary: 'Родители не едут в деревню.',
      visibility: 'assistant-visible',
    });
    expect(
      await screen.findByRole('button', { name: 'Родители не едут в деревню' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Родители остаются в городе' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Создано фактов канона: 1')).toBeInTheDocument();
  });

  it('extracts draft story lines through a multi-pass AI pipeline before creating selected quests', async () => {
    let createdIndex = 0;
    const storyCodexCreateEntity = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createEntity'>,
      ): Promise<IpcResponse<'storyCodex:createEntity'>> => {
        createdIndex += 1;

        return storyCodexEntity({
          attributes: input.attributes ?? {},
          id: `generated-storyline-${createdIndex}`,
          kindId: input.kindId,
          label: input.label,
          projectId: input.projectId,
          summary: input.summary,
          visibility: input.visibility,
        });
      },
    );
    let sendIndex = 0;
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      summary: '12 лет. Младший брат.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      summary: '14 лет. Старшая сестра.',
    });
    const house = storyCodexEntity({
      attributes: { name: 'Дом бабушки' },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      projectId: 'project-1',
      summary: 'База летних каникул.',
    });

    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Летнее эхо',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: [
              'Максим и Алина едут к бабушке с дедушкой.',
              'Максим обижен на сестру, но хочет понять, можно ли вернуть прежнюю близость.',
              'В деревне есть старый секрет, который может проверить их доверие.',
            ].join('\n'),
          },
        }),
        sessionsValue: [],
        storyCodexEntitiesValue: [maxim, alina, house],
        storyCodexCreateEntity,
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
          }),
          storyProfileField({
            id: 'storyline-engine',
            key: 'engine',
            kindId: 'quest',
            label: 'Движок',
            storagePath: 'attributes.engine',
            sortOrder: 40,
            valueFormat: 'compact_tags',
          }),
          storyProfileField({
            id: 'storyline-stakes',
            key: 'stakes',
            kindId: 'quest',
            label: 'Ставки',
            storagePath: 'attributes.stakes',
            sortOrder: 50,
            valueFormat: 'compact_tags',
          }),
          storyProfileField({
            id: 'storyline-beats',
            key: 'beats',
            kindId: 'quest',
            label: 'Биты',
            storagePath: 'attributes.beats',
            sortOrder: 60,
            valueFormat: 'compact_tags',
          }),
        ],
        chatRuntimeSendMessage: async (input) => {
          sendIndex += 1;
          const contentByStep = [
            [
              'Возможные сюжетные линии:',
              '',
              '- Примирение Максима и Алины',
              '  Роль: главная эмоциональная арка.',
              '  Основание: Максим обижен на сестру, но хочет понять, можно ли вернуть прежнюю близость.',
              '',
              '- Дом бабушки',
              '  Почему спорно: это локация, а не сюжетная линия.',
              '',
              '- Тайна деревни',
              '  Роль: фоновая интрига, которая проверяет доверие брата и сестры.',
            ].join('\n'),
            JSON.stringify({
              tool: 'storylines.validate_candidates',
              summary: 'Проверил сюжетные линии и убрал сущности.',
              candidates: [
                {
                  name: 'Дом бабушки',
                  label: 'Дом бабушки',
                  evidence: 'Локация летних каникул.',
                },
                {
                  name: 'Примирение Максима и Алины',
                  label: 'Примирение Максима и Алины',
                  evidence: 'Обида Максима и попытка Алины вернуть близость.',
                },
                {
                  name: 'Тайна деревни',
                  label: 'Тайна деревни',
                  evidence: 'Старый секрет проверяет доверие детей.',
                },
              ],
            }),
            [
              'Линия строится вокруг обиды Максима и желания Алины вернуть прежнее тепло.',
              'Конфликт стартует с поездки в деревню, проходит через проверки доверия и может завершиться выбором Максима: отомстить или впервые поговорить честно.',
            ].join('\n'),
            JSON.stringify({
              tool: 'storylines.normalize_profile',
              summary: 'Главная эмоциональная линия брата и сестры.',
              storyline: {
                name: 'Летнее примирение',
                label: 'Летнее примирение',
                sourceNodeId: 'model-renamed-source',
                dramatic_question: 'Смогут ли Максим и Алина снова доверять друг другу?',
                engine: 'обида младшего брата; попытка сестры вернуть близость',
                stakes: 'семейная связь; летние каникулы',
                beats: 'дистанция; проверка доверия; честный разговор',
                entry_point: 'поездка в деревню',
                resolution_options: 'примирение через честный разговор; новая дистанция',
                related_entities: 'Максим; Алина; Дом бабушки',
                state: 'черновик',
              },
            }),
          ];

          return {
            assistantMessage: message({
              content: contentByStep[sendIndex - 1] ?? '{}',
              id: `assistant-storyline-pipeline-${sendIndex}`,
              orderIndex: sendIndex,
              role: 'assistant',
              sessionId: input.sessionId,
            }),
            runId: `run-storylines-${sendIndex}`,
            userMessage: message({
              content: input.content,
              id: `user-storyline-pipeline-${sendIndex}`,
              role: 'user',
              sessionId: input.sessionId,
            }),
          };
        },
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Показать слой линий истории' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Создать линии из черновика',
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание линий истории из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Добавить Примирение Максима и Алины')).toBeChecked();
    expect(within(dialog).getByLabelText('Добавить Тайна деревни')).toBeChecked();
    expect(within(dialog).queryByLabelText('Добавить Дом бабушки')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText('Добавить Тайна деревни'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));

    expect(await within(dialog).findByText('Профилирование')).toBeInTheDocument();
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-layer-storylines',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI слой: линии истории',
        settings: expect.objectContaining({
          storyLayerAssistant: expect.objectContaining({
            kind: 'story-layer-storylines',
            layerId: 'storylines',
          }),
        }),
      }),
    );
    const candidateSearchPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('сюжетные линии')) ?? '';

    expect(candidateSearchPrompt).toMatch(/первый, черновой проход/iu);
    expect(candidateSearchPrompt).toMatch(/не возвращай JSON/iu);
    expect(candidateSearchPrompt).toMatch(
      /не являются персонажами, группами, локациями или каноном/iu,
    );
    const candidateValidationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('storylines.validate_candidates')) ?? '';

    expect(candidateValidationPrompt).toMatch(/Текстовый результат первого прохода/iu);
    expect(candidateValidationPrompt).toMatch(/Дом бабушки/iu);
    const normalizationPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) => systemPrompt?.includes('storylines.normalize_profile')) ?? '';

    expect(normalizationPrompt).toMatch(
      /name и label должны быть ровно "Примирение Максима и Алины"/iu,
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Найди возможные сюжетные линии'),
        contextMode: 'stateless',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        content: expect.stringContaining(
          'Составь подробный профиль линии истории: Примирение Максима и Алины',
        ),
        contextMode: 'stateless',
        runtimeSettings: expect.objectContaining({
          temperature: 0.9,
          topP: 0.97,
        }),
      }),
    );

    await waitFor(() => {
      expect(storyCodexCreateEntity).toHaveBeenCalledTimes(1);
    });
    expect(storyCodexCreateEntity).toHaveBeenCalledWith({
      attributes: expect.objectContaining({
        beats: 'дистанция; проверка доверия; честный разговор',
        dramatic_question: 'Смогут ли Максим и Алина снова доверять друг другу?',
        engine: 'обида младшего брата; попытка сестры вернуть близость',
        entry_point: 'поездка в деревню',
        name: 'Примирение Максима и Алины',
        related_entities: 'Максим; Алина; Дом бабушки',
        resolution_options: 'примирение через честный разговор; новая дистанция',
        sourceNodeId: expect.stringMatching(/^candidate-\d+-/u),
        stakes: 'семейная связь; летние каникулы',
        state: 'черновик',
        storyLineProfileVersion: 2,
      }),
      kindId: 'quest',
      label: 'Примирение Максима и Алины',
      projectId: 'project-1',
      summary: 'Главная эмоциональная линия брата и сестры.',
      visibility: 'assistant-visible',
    });
    expect(
      await screen.findByRole('button', { name: 'Примирение Максима и Алины' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Летнее примирение' })).not.toBeInTheDocument();
    expect(screen.getByText('Создано линий истории: 1')).toBeInTheDocument();
  });

  it('runs a stateless scene readiness audit from the Story Hub tools', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      summary: '12 лет, протагонист.',
    });
    const house = storyCodexEntity({
      attributes: { name: 'Дом бабушки' },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      projectId: 'project-1',
      summary: 'База каникул.',
    });
    const storyline = storyCodexEntity({
      attributes: { name: 'Примирение брата и сестры' },
      id: 'storyline-siblings',
      kindId: 'quest',
      label: 'Примирение брата и сестры',
      projectId: 'project-1',
      summary: 'Главная эмоциональная линия.',
    });
    const canon = storyCodexEntity({
      attributes: { name: 'Родители не едут' },
      id: 'rule-parents',
      kindId: 'rule',
      label: 'Родители не едут',
      projectId: 'project-1',
      summary: 'Дети едут без родителей.',
    });
    const relation = storyCodexRelation({
      relationType: 'место каникул',
      sourceEntityId: 'character-maxim',
      targetEntityId: 'location-house',
    });
    const relationWithMissingEndpoint = storyCodexRelation({
      id: 'relation-missing-endpoint',
      relationType: 'архивная зацепка',
      sourceEntityId: 'character-maxim',
      targetEntityId: 'missing-internal-location',
    });
    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Летнее эхо',
          type: 'interactive-story',
          storySetup: {
            parameters: {
              agencyMode: 'hybrid',
              detailLevel: 'balanced',
              genreDynamics: {
                baseline: 'Тёплая подростковая повседневность с ироничной семейной драмой.',
                deescalationTriggers: 'примирение; честный разговор; отказ Максима от мести',
                escalationTriggers: 'месть Максима; нарушение деревенского табу; уход в тайну',
                latentLayer: 'древняя деревенская мистика как скрытый слой, а не постоянный хоррор',
                narratorRule: 'Не нагнетай хоррор без сюжетного триггера в текущей сцене.',
                upperBound: 'психологический мистический хоррор только при тяжёлой эскалации',
              },
              genres: ['Слайс-оф-лайф'],
              notes: '',
              pace: 'Размеренный',
              perspective: 'third-person-limited',
              rating: 'teen',
              toneTags: ['Теплый'],
            },
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: 'Максим и Алина едут в деревню к бабушке и дедушке.',
          },
        }),
        sessionsValue: [],
        storyCodexEntitiesValue: [maxim, house, storyline, canon],
        storyCodexRelationsValue: [relation, relationWithMissingEndpoint],
        chatRuntimeSendMessage: async (input) => ({
          assistantMessage: message({
            content: [
              'Готовность к сценам: средняя.',
              'Сильные стороны: есть герой, место, канон и главная линия.',
              'Пробелы: не хватает стартовой сцены и цели первой сцены.',
            ].join('\n'),
            id: 'assistant-readiness-audit',
            orderIndex: 1,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: 'run-readiness-audit',
          userMessage: message({
            content: input.content,
            id: 'user-readiness-audit',
            role: 'user',
            sessionId: input.sessionId,
          }),
        }),
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты слоя' })).getByRole('button', {
        name: 'Проверить готовность к сценам',
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Аудит готовности к сценам' });
    expect(await within(dialog).findByText('Готовность к сценам: средняя.')).toBeInTheDocument();
    expect(within(dialog).getByText(/не хватает стартовой сцены/iu)).toBeInTheDocument();

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-readiness-audit',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI аудит: готовность к сценам',
        settings: expect.objectContaining({
          storyReadinessAudit: expect.objectContaining({
            kind: 'story-readiness-audit',
          }),
        }),
      }),
    );
    const auditSystemPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt)
        .find((systemPrompt) =>
          systemPrompt?.includes('аудитор готовности интерактивной истории'),
        ) ?? '';

    expect(auditSystemPrompt.length).toBeLessThanOrEqual(30000);
    expect(auditSystemPrompt).toMatch(/жанров[а-яё]+ динамик[а-яё]+/iu);
    expect(auditSystemPrompt).toMatch(/скрытый жанровый слой/iu);
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('Не нагнетай хоррор без сюжетного триггера'),
        contextMode: 'stateless',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('Связи'),
      }),
    );
    const auditUserPrompt = chatRuntimeSendMessage.mock.calls[0]?.[0].content ?? '';
    expect(auditUserPrompt).toMatch(
      /Персонажи:\n- Максим \(CH_MAKSIM_1\): 12 лет, протагонист\./iu,
    );
    expect(auditUserPrompt).not.toContain('missing-internal-location');
  });

  it('opens a relation settings screen from Story Hub and saves relation details', async () => {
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Открыть связь брат и сестра' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть связь брат и сестра' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/relations/relation-siblings',
      );
    });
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
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('archives a relation from the relations tools sidebar after confirmation', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      refSlug: 'CH_ALINA_1',
    });
    const siblingRelation = storyCodexRelation({
      id: 'relation-siblings',
      projectId: 'project-1',
      relationType: 'брат/сестра',
      sourceEntityId: 'character-maxim',
      targetEntityId: 'character-alina',
    });
    const { storyCodexArchiveRelation } = await renderProjectRoute({
      projectValue: project({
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Открыть связь брат/сестра' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    const sidebar = await screen.findByRole('complementary', { name: 'Инструменты связей' });

    expect(within(sidebar).getByText('брат/сестра')).toBeInTheDocument();
    fireEvent.click(
      within(sidebar).getByRole('button', {
        name: 'Вывести связь из игры брат/сестра: Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1)',
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Вывести связь из игры?' });
    expect(
      within(dialog).getByText(/Максим \(CH_MAKSIM_1\) -> Алина \(CH_ALINA_1\)/),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вывести из игры' }));

    await waitFor(() => {
      expect(storyCodexArchiveRelation).toHaveBeenCalledWith({
        id: 'relation-siblings',
        projectId: 'project-1',
      });
    });
    expect(screen.queryByRole('dialog', { name: 'Вывести связь из игры?' })).not.toBeInTheDocument();
    expect(within(sidebar).queryByText('брат/сестра')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Открыть связь брат/сестра' }),
    ).not.toBeInTheDocument();
    expect(within(sidebar).getByText('Связь удалена.')).toBeInTheDocument();
  });

  it('shows separate draft relation tools that are independent from the active layer', async () => {
    await renderProjectRoute({
      projectValue: project({
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Максим и Алина едут в деревню.',
        },
      }),
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Показать слой локаций' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    const sidebar = await screen.findByRole('complementary', { name: 'Инструменты связей' });

    expect(
      within(sidebar).queryByRole('button', { name: 'Создать связи из черновика' }),
    ).not.toBeInTheDocument();
    expect(
      within(sidebar).getByRole('button', { name: 'Создать связи персонажей' }),
    ).toBeInTheDocument();
    expect(
      within(sidebar).getByRole('button', { name: 'Создать связи групп' }),
    ).toBeInTheDocument();
    expect(
      within(sidebar).getByRole('button', {
        name: 'Создать связи персонажей/групп с локациями',
      }),
    ).toBeInTheDocument();
    expect(
      within(sidebar).getByRole('button', { name: 'Создать связи между локациями' }),
    ).toBeInTheDocument();
    expect(
      within(sidebar).getByRole('button', { name: 'Создать связи канона' }),
    ).toBeInTheDocument();
  });

  it('extracts only character-to-character draft relations through the character relation tool', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      refSlug: 'CH_MAKSIM_1',
      summary: '12 лет, младший брат.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      refSlug: 'CH_ALINA_1',
      summary: '14 лет, старшая сестра.',
    });
    const house = storyCodexEntity({
      attributes: { name: 'Дом бабушки' },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      projectId: 'project-1',
      refSlug: 'LOC_HOUSE_1',
      summary: 'База летних каникул.',
    });
    const grandma = storyCodexEntity({
      attributes: { name: 'Бабушка' },
      id: 'character-grandma',
      kindId: 'character',
      label: 'Бабушка',
      projectId: 'project-1',
      refSlug: 'CH_GRANDMA_1',
      summary: 'Хозяйка дома, у которой дети проводят лето.',
    });
    const grandpa = storyCodexEntity({
      attributes: { name: 'Дедушка' },
      id: 'character-grandpa',
      kindId: 'character',
      label: 'Дедушка',
      projectId: 'project-1',
      refSlug: 'CH_GRANDPA_1',
      summary: 'Хозяин дома, у которого дети проводят лето.',
    });
    const family = storyCodexEntity({
      attributes: { name: 'Семья' },
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья',
      projectId: 'project-1',
      refSlug: 'GR_FAMILY_1',
      summary: 'Семейная система летних каникул.',
    });
    const relationWithMissingEndpoint = storyCodexRelation({
      id: 'relation-missing-endpoint',
      relationType: 'черновая связь',
      sourceEntityId: 'character-maxim',
      targetEntityId: 'missing-internal-location',
    });
    const normalizedRelations = [
      {
        dynamics: 'общий дом; совместная опека; тихое старшее поколение',
        evidence: 'Дети каждый год ездят в деревню к бабушке с дедушкой.',
        relationType: 'супруги и хозяева дома',
        sourceEntityId: 'character-grandma',
        sourceRefSlug: 'CH_GRANDMA_1',
        strength: 85,
        summary: 'Бабушка и дедушка связаны как хозяева общего дома.',
        targetEntityId: 'character-grandpa',
        targetRefSlug: 'CH_GRANDPA_1',
        tension: '',
      },
      {
        dynamics: 'обида; попытка вернуть близость; старшая сестра и младший брат',
        evidence: 'Максим обижен на Алину, а Алина хочет вернуть прежнюю близость.',
        relationType: 'брат/сестра',
        sourceEntityId: 'character-maxim',
        sourceRefSlug: 'CH_MAKSIM_1',
        strength: 90,
        summary: 'Максим и Алина связаны как брат и сестра с напряженной близостью.',
        targetEntityId: 'character-alina',
        targetRefSlug: 'CH_ALINA_1',
        tension: 'Максим чувствует обиду из-за родительского внимания к Алине',
      },
      {
        dynamics: 'летняя опека; семейный дом; старшее поколение принимает внука',
        evidence: 'Максим каждый год ездит в деревню к бабушке с дедушкой.',
        relationType: 'бабушка/внук',
        sourceEntityId: 'character-grandma',
        sourceRefSlug: 'CH_GRANDMA_1',
        strength: 80,
        summary: 'Бабушка принимает Максима как внука на летние каникулы.',
        targetEntityId: 'character-maxim',
        targetRefSlug: 'CH_MAKSIM_1',
        tension: '',
      },
      {
        dynamics: 'летняя опека; семейный дом; старшее поколение принимает внучку',
        evidence: 'Алина каждый год ездит в деревню к бабушке с дедушкой.',
        relationType: 'бабушка/внучка',
        sourceEntityId: 'character-grandma',
        sourceRefSlug: 'CH_GRANDMA_1',
        strength: 80,
        summary: 'Бабушка принимает Алину как внучку на летние каникулы.',
        targetEntityId: 'character-alina',
        targetRefSlug: 'CH_ALINA_1',
        tension: '',
      },
      {
        dynamics: 'летняя опека; семейный дом; старшее поколение принимает внука',
        evidence: 'Максим каждый год ездит в деревню к бабушке с дедушкой.',
        relationType: 'дедушка/внук',
        sourceEntityId: 'character-grandpa',
        sourceRefSlug: 'CH_GRANDPA_1',
        strength: 80,
        summary: 'Дедушка принимает Максима как внука на летние каникулы.',
        targetEntityId: 'character-maxim',
        targetRefSlug: 'CH_MAKSIM_1',
        tension: '',
      },
      {
        dynamics: 'летняя опека; семейный дом; старшее поколение принимает внучку',
        evidence: 'Алина каждый год ездит в деревню к бабушке с дедушкой.',
        relationType: 'дедушка/внучка',
        sourceEntityId: 'character-grandpa',
        sourceRefSlug: 'CH_GRANDPA_1',
        strength: 80,
        summary: 'Дедушка принимает Алину как внучку на летние каникулы.',
        targetEntityId: 'character-alina',
        targetRefSlug: 'CH_ALINA_1',
        tension: '',
      },
    ] as const;
    let createdRelationIndex = 0;
    const storyCodexCreateRelation = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createRelation'>,
      ): Promise<IpcResponse<'storyCodex:createRelation'>> => {
        createdRelationIndex += 1;

        return storyCodexRelation({
          attributes: input.attributes ?? {},
          id: `generated-relation-${createdRelationIndex}`,
          projectId: input.projectId,
          reachJson: input.reachJson ?? { all: true, holders: [] },
          relationType: input.relationType,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
        });
      },
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: [
              'Максим обижен на Алину, потому что родители уделяют ей больше внимания.',
              'Алина хочет вернуть прежнюю близость с братом.',
              'Они каждый год ездят в деревню к бабушке с дедушкой.',
              'В деревне дети живут в доме бабушки и дедушки.',
            ].join('\n'),
          },
        }),
        sessionsValue: [],
        storyCodexCreateRelation,
        storyCodexEntitiesValue: [maxim, alina, grandma, grandpa, family, house],
        storyCodexRelationsValue: [relationWithMissingEndpoint],
        chatRuntimeSendMessage: async (input) => {
          sendIndex += 1;
          let content = '{}';

          if (sendIndex === 1) {
            content = [
              'social_relations',
              '- Максим -> Алина: брат/сестра',
              '- Максим -> Семья: член семьи',
              '- Алина -> Семья: член семьи',
              '- Максим -> Дом бабушки: живет летом',
            ].join('\n');
          } else if (sendIndex === 2) {
            content = [
              'family_kinship_audit',
              '- Бабушка -> Максим: бабушка/внук',
              '- Бабушка -> Алина: бабушка/внучка',
              '- Дедушка -> Максим: дедушка/внук',
              '- Дедушка -> Алина: дедушка/внучка',
            ].join('\n');
          } else if (sendIndex === 3) {
            content = [
              'character_pair_audit',
              '- Бабушка -> Дедушка: супруги и хозяева дома',
              '- Максим -> Алина: брат/сестра',
              '- Максим -> Дом бабушки: живет летом',
            ].join('\n');
          } else if (sendIndex === 4) {
            content = JSON.stringify({
              tool: 'relations.validate_candidates',
              summary: 'Собрал связи персонажей из профильных проходов.',
              candidates: [
                ...normalizedRelations.map((relation) => ({
                  evidence: relation.evidence,
                  relationType: relation.relationType,
                  sourceRefSlug: relation.sourceRefSlug,
                  strength: relation.strength,
                  targetRefSlug: relation.targetRefSlug,
                })),
                {
                  dynamics: 'дом принадлежит семейной системе; место общего быта и каникул',
                  evidence: 'Бабушка с дедушкой принимают детей в деревне каждый год.',
                  relationType: 'семейный дом',
                  sourceRefSlug: 'GR_FAMILY_1',
                  strength: 70,
                  summary: 'Дом бабушки является семейной базой каникул.',
                  targetRefSlug: 'LOC_HOUSE_1',
                  tension: 'внутри уютного дома скрывается деревенский секрет',
                },
                {
                  dynamics:
                    'родственная принадлежность; летняя опека; зависимость детей от взрослых',
                  evidence: 'Максим и Алина каждый год ездят к бабушке с дедушкой.',
                  relationType: 'член семьи',
                  sourceRefSlug: 'CH_MAKSIM_1',
                  strength: 75,
                  summary: 'Максим принадлежит к семейной системе каникул.',
                  targetRefSlug: 'GR_FAMILY_1',
                  tension: 'родительское внимание к Алине отражается на семье',
                },
                {
                  dynamics: 'летняя база; зависимость от быта бабушкиного дома; старт истории',
                  evidence: 'Дети каждый год ездят в деревню к бабушке с дедушкой.',
                  relationType: 'живет летом',
                  sourceRefSlug: 'CH_MAKSIM_1',
                  strength: 55,
                  summary: 'Максим живет летом в доме бабушки.',
                  targetRefSlug: 'LOC_HOUSE_1',
                  tension: 'дом становится местом конфликта и тайны',
                },
                {
                  sourceRefSlug: 'location-house',
                  targetRefSlug: 'missing-village',
                  relationType: 'находится в деревне',
                  evidence: 'Деревня не заведена как сущность.',
                  strength: 20,
                },
              ],
            });
          } else {
            const profileIndex = Math.floor((sendIndex - 5) / 2);
            const relation = normalizedRelations[profileIndex];

            if (relation && (sendIndex - 5) % 2 === 0) {
              content = [
                `${relation.summary}`,
                `Динамика: ${relation.dynamics}.`,
                `Напряжение: ${relation.tension}.`,
              ].join('\n');
            } else if (relation) {
              content = JSON.stringify({
                tool: 'relations.normalize_profile',
                summary: 'Связь нормализована.',
                relation,
              });
            }
          }

          return {
            assistantMessage: message({
              content,
              id: `assistant-relations-pipeline-${sendIndex}`,
              orderIndex: sendIndex,
              role: 'assistant',
              sessionId: input.sessionId,
            }),
            runId: `run-relations-${sendIndex}`,
            userMessage: message({
              content: input.content,
              id: `user-relations-pipeline-${sendIndex}`,
              role: 'user',
              sessionId: input.sessionId,
            }),
          };
        },
      });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи персонажей',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText(
        'Добавить Бабушка (CH_GRANDMA_1) -> Дедушка (CH_GRANDPA_1): супруги и хозяева дома',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Бабушка (CH_GRANDMA_1) -> Максим (CH_MAKSIM_1): бабушка/внук',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Бабушка (CH_GRANDMA_1) -> Алина (CH_ALINA_1): бабушка/внучка',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Дедушка (CH_GRANDPA_1) -> Максим (CH_MAKSIM_1): дедушка/внук',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Дедушка (CH_GRANDPA_1) -> Алина (CH_ALINA_1): дедушка/внучка',
      ),
    ).toBeChecked();
    expect(within(dialog).queryByText('Максим -> Семья')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Максим -> Дом бабушки')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Семья -> Дом бабушки')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('missing-village')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    await waitFor(() => {
      expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: 'story-relations',
      });
    });
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        title: 'AI связи',
        settings: expect.objectContaining({
          storyLayerAssistant: expect.objectContaining({
            kind: 'story-relations',
            layerId: 'relations',
          }),
        }),
      }),
    );
    const relationToolPromptTexts = collectStoryHubToolPromptTexts({
      chatRuntimeSendMessage,
      sessionsUpdate,
    });
    const candidateSearchPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: social_relations'),
      ) ?? '';

    expect(candidateSearchPrompt).toMatch(/не возвращай JSON/iu);
    expect(candidateSearchPrompt).toMatch(/только персонаж ↔ персонаж/iu);
    expect(candidateSearchPrompt).toMatch(/Не возвращай связи персонаж ↔ группа/iu);
    expect(candidateSearchPrompt).toContain(
      '- Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
    );
    expect(candidateSearchPrompt).not.toContain('- Сущность A -> Сущность B: тип связи');
    const firstRelationToolInput = chatRuntimeSendMessage.mock.calls[0]?.[0];

    expect(firstRelationToolInput).toEqual(
      expect.objectContaining({
        contextMode: 'stateless',
        content: expect.stringMatching(/только.*персонаж|character-to-character/iu),
      }),
    );
    expect(firstRelationToolInput?.content.split('\n')[0]).not.toMatch(/групп/iu);
    const familyKinshipAuditPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: family_kinship_audit'),
      ) ?? '';

    expect(familyKinshipAuditPrompt).toMatch(/родственн[а-яё]+ сетк[а-яё]+/iu);
    expect(familyKinshipAuditPrompt).toMatch(/только персонаж ↔ персонаж/iu);
    expect(familyKinshipAuditPrompt).toMatch(/Бабушка.*Максим|Максим.*Бабушка/iu);
    expect(familyKinshipAuditPrompt).toMatch(/Дедушка.*Алина|Алина.*Дедушка/iu);
    expect(familyKinshipAuditPrompt).toContain(
      'KEEP Бабушка (CH_GRANDMA_1) -> Максим (CH_MAKSIM_1): бабушка/внук.',
    );
    expect(familyKinshipAuditPrompt).not.toContain('KEEP Бабушка -> Максим');
    const characterPairAuditPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: character_pair_audit'),
      ) ?? '';

    expect(characterPairAuditPrompt).toMatch(/аудит пар персонажей/iu);
    expect(characterPairAuditPrompt).toMatch(/Матрица пар персонажей/iu);
    expect(characterPairAuditPrompt).toMatch(/Максим.*Алина|Алина.*Максим/iu);
    expect(characterPairAuditPrompt).toMatch(/Максим.*Бабушка|Бабушка.*Максим/iu);
    expect(characterPairAuditPrompt).toMatch(/бабушка.*дедушка|дедушка.*бабушка/iu);
    const entityLocationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: entity_location_relations'),
      ) ?? '';

    expect(entityLocationPrompt).toBe('');
    expect(
      relationToolPromptTexts.some((systemPrompt) =>
        systemPrompt.includes('Категория прохода: location_topology'),
      ),
    ).toBe(false);
    const candidateValidationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('relations.validate_candidates'),
      ) ?? '';

    expect(candidateValidationPrompt).toMatch(/sourceRefSlug/iu);
    expect(candidateValidationPrompt).toMatch(/Максим \(CH_MAKSIM_1\)/iu);
    expect(candidateValidationPrompt).toMatch(/refSlug=CH_MAKSIM_1/iu);
    expect(candidateValidationPrompt).toMatch(/sourceRefSlug.*точн[а-яё]+ refSlug/iu);
    expect(candidateValidationPrompt).toMatch(/targetRefSlug.*точн[а-яё]+ refSlug/iu);
    expect(candidateValidationPrompt).not.toMatch(
      /sourceEntityId|targetEntityId|id=character-maxim/iu,
    );
    expect(candidateValidationPrompt).not.toMatch(
      /sourceRefSlug.*метк[а-яё]+|targetRefSlug.*метк[а-яё]+/iu,
    );
    expect(candidateValidationPrompt).not.toContain('missing-internal-location');
    expect(candidateValidationPrompt).toMatch(/Не придумывай сущности/iu);
    expect(candidateValidationPrompt).toMatch(/Режим тула связей: characters/iu);
    expect(candidateValidationPrompt).toMatch(/social_relations/iu);
    expect(candidateValidationPrompt).toMatch(/family_kinship_audit/iu);
    expect(candidateValidationPrompt).toMatch(/character_pair_audit/iu);
    expect(candidateValidationPrompt).not.toMatch(/entity_location_relations/iu);
    expect(candidateValidationPrompt).not.toMatch(/location_topology/iu);
    expect(
      chatRuntimeSendMessage.mock.calls.every(([input]) => input.contextMode === 'stateless'),
    ).toBe(true);
    await waitFor(() => {
      expect(storyCodexCreateRelation).toHaveBeenCalledTimes(normalizedRelations.length);
    });
    const relationProfileNormalizationPrompt =
      collectStoryHubToolPromptTexts({
        chatRuntimeSendMessage,
        sessionsUpdate,
      }).find((systemPrompt) => systemPrompt.includes('relations.normalize_profile')) ?? '';

    expect(relationProfileNormalizationPrompt).toMatch(/sourceRefSlug.*CH_GRANDMA_1/iu);
    expect(relationProfileNormalizationPrompt).toMatch(/targetRefSlug.*CH_GRANDPA_1/iu);
    expect(relationProfileNormalizationPrompt).not.toMatch(
      /или используй человеческ[а-яё]+ метк/iu,
    );
    expect(storyCodexCreateRelation.mock.calls.map(([input]) => input)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'супруги и хозяева дома',
          sourceEntityId: 'character-grandma',
          targetEntityId: 'character-grandpa',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'брат/сестра',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'character-alina',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'бабушка/внук',
          sourceEntityId: 'character-grandma',
          targetEntityId: 'character-maxim',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'бабушка/внучка',
          sourceEntityId: 'character-grandma',
          targetEntityId: 'character-alina',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'дедушка/внук',
          sourceEntityId: 'character-grandpa',
          targetEntityId: 'character-maxim',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'дедушка/внучка',
          sourceEntityId: 'character-grandpa',
          targetEntityId: 'character-alina',
        }),
      ]),
    );
    expect(storyCodexCreateRelation).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: expect.objectContaining({
          sourceNodeId: expect.stringMatching(/^relation-candidate-\d+-/u),
          storyRelationProfileVersion: 1,
        }),
        reachJson: { all: true, holders: [] },
      }),
    );
    expect(screen.getByText(`Создано связей: ${normalizedRelations.length}`)).toBeInTheDocument();
  });

  it('extracts group membership and group-to-group draft relations through dedicated group passes', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      refSlug: 'CH_MAKSIM_1',
      summary: '12 лет, младший брат.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      refSlug: 'CH_ALINA_1',
      summary: '14 лет, старшая сестра.',
    });
    const den = storyCodexEntity({
      attributes: { name: 'Дэн' },
      id: 'character-den',
      kindId: 'character',
      label: 'Дэн',
      projectId: 'project-1',
      refSlug: 'CH_DEN_1',
      summary: 'негласный лидер местной компании.',
    });
    const tema = storyCodexEntity({
      attributes: { name: 'Тёма' },
      id: 'character-tema',
      kindId: 'character',
      label: 'Тёма',
      projectId: 'project-1',
      refSlug: 'CH_TEMA_1',
      summary: 'местный друг Максима.',
    });
    const sasha = storyCodexEntity({
      attributes: { name: 'Сашка' },
      id: 'character-sasha',
      kindId: 'character',
      label: 'Сашка',
      projectId: 'project-1',
      refSlug: 'CH_SASHKA_1',
      summary: 'местный друг Максима.',
    });
    const family = storyCodexEntity({
      attributes: { name: 'Семья Максима' },
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья Максима',
      projectId: 'project-1',
      refSlug: 'GR_FAMILY_1',
      summary: 'приезжие дети и их семейный круг.',
    });
    const localFriends = storyCodexEntity({
      attributes: { name: 'Компания местных друзей' },
      id: 'group-local-friends',
      kindId: 'faction',
      label: 'Компания местных друзей',
      projectId: 'project-1',
      refSlug: 'GR_LOCAL_FRIENDS_1',
      summary: 'местные дети, зовущие Максима к секретной базе.',
    });
    const house = storyCodexEntity({
      attributes: { name: 'Дом бабушки' },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      projectId: 'project-1',
      refSlug: 'LOC_HOUSE_1',
      summary: 'база летних каникул.',
    });
    const normalizedRelations = [
      {
        dynamics: 'семейная принадлежность; летняя опека; приезжий ребенок',
        evidence: 'Максим приезжает к бабушке с дедушкой вместе с Алиной.',
        relationType: 'член семьи',
        sourceEntityId: 'character-maxim',
        strength: 80,
        summary: 'Максим входит в семейный круг летних каникул.',
        targetEntityId: 'group-family',
        tension: 'внутри семьи есть обида из-за внимания к Алине',
      },
      {
        dynamics: 'семейная принадлежность; старшая сестра; приезжий ребенок',
        evidence: 'Алина приезжает вместе с Максимом к бабушке с дедушкой.',
        relationType: 'член семьи',
        sourceEntityId: 'character-alina',
        strength: 80,
        summary: 'Алина входит в семейный круг летних каникул.',
        targetEntityId: 'group-family',
        tension: '',
      },
      {
        dynamics: 'неформальное лидерство; местные дети; доступ к секретной базе',
        evidence: 'Дэн негласный лидер компании местных друзей.',
        relationType: 'лидер компании',
        sourceEntityId: 'character-den',
        strength: 75,
        summary: 'Дэн ведет компанию местных друзей.',
        targetEntityId: 'group-local-friends',
        tension: '',
      },
      {
        dynamics: 'местный друг; совместные вылазки; летняя компания',
        evidence: 'Тёма и Сашка - местные друзья Максима.',
        relationType: 'участник компании',
        sourceEntityId: 'character-tema',
        strength: 65,
        summary: 'Тёма входит в компанию местных друзей.',
        targetEntityId: 'group-local-friends',
        tension: '',
      },
      {
        dynamics: 'местный друг; совместные вылазки; летняя компания',
        evidence: 'Тёма и Сашка - местные друзья Максима.',
        relationType: 'участник компании',
        sourceEntityId: 'character-sasha',
        strength: 65,
        summary: 'Сашка входит в компанию местных друзей.',
        targetEntityId: 'group-local-friends',
        tension: '',
      },
      {
        dynamics: 'приезжие дети и местные друзья; летнее сближение; социальная граница',
        evidence: 'У Максима и Алины в деревне есть местные друзья.',
        relationType: 'приезжие и местные дети',
        sourceEntityId: 'group-family',
        strength: 55,
        summary: 'Семья Максима и компания местных друзей пересекаются через летние каникулы.',
        targetEntityId: 'group-local-friends',
        tension: 'местные знают деревню лучше и задают правила вылазок',
      },
    ] as const;
    const relationRefSlugById = new Map([
      ['character-maxim', 'CH_MAKSIM_1'],
      ['character-alina', 'CH_ALINA_1'],
      ['character-den', 'CH_DEN_1'],
      ['character-tema', 'CH_TEMA_1'],
      ['character-sasha', 'CH_SASHKA_1'],
      ['group-family', 'GR_FAMILY_1'],
      ['group-local-friends', 'GR_LOCAL_FRIENDS_1'],
      ['location-house', 'LOC_HOUSE_1'],
    ]);
    let createdRelationIndex = 0;
    const storyCodexCreateRelation = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createRelation'>,
      ): Promise<IpcResponse<'storyCodex:createRelation'>> => {
        createdRelationIndex += 1;

        return storyCodexRelation({
          attributes: input.attributes ?? {},
          id: `generated-group-relation-${createdRelationIndex}`,
          projectId: input.projectId,
          reachJson: input.reachJson ?? { all: true, holders: [] },
          relationType: input.relationType,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
        });
      },
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: [
            'Максим и Алина каждый год приезжают в деревню к бабушке с дедушкой.',
            'В деревне у них есть трое местных друзей: Дэн, Тёма и Сашка.',
            'Дэн негласный лидер местной компании и зовет детей к секретной базе.',
          ].join('\n'),
        },
      }),
      sessionsValue: [],
      storyCodexCreateRelation,
      storyCodexEntitiesValue: [maxim, alina, den, tema, sasha, family, localFriends, house],
      chatRuntimeSendMessage: async (input) => {
        sendIndex += 1;
        let content = '{}';

        if (sendIndex === 1) {
          content = [
            'group_membership_audit',
            '- Максим -> Семья Максима: член семьи',
            '- Алина -> Семья Максима: член семьи',
            '- Дэн -> Компания местных друзей: лидер компании',
            '- Тёма -> Компания местных друзей: участник компании',
            '- Сашка -> Компания местных друзей: участник компании',
            '- Максим -> Дом бабушки: живет летом',
          ].join('\n');
        } else if (sendIndex === 2) {
          content = [
            'group_to_group_audit',
            '- Семья Максима -> Компания местных друзей: приезжие и местные дети',
            '- Компания местных друзей -> Дом бабушки: место сбора',
            '- Максим -> Алина: брат/сестра',
          ].join('\n');
        } else if (sendIndex === 3) {
          content = JSON.stringify({
            tool: 'relations.validate_candidates',
            summary: 'Собрал групповые связи из специализированных проходов.',
            candidates: [
              ...normalizedRelations.map((relation) => ({
                evidence: relation.evidence,
                relationType: relation.relationType,
                sourceRefSlug:
                  relationRefSlugById.get(relation.sourceEntityId) ?? relation.sourceEntityId,
                strength: relation.strength,
                targetRefSlug:
                  relationRefSlugById.get(relation.targetEntityId) ?? relation.targetEntityId,
              })),
              {
                evidence: 'Дом бабушки - база каникул.',
                relationType: 'летняя база',
                sourceRefSlug: 'GR_FAMILY_1',
                strength: 70,
                targetRefSlug: 'LOC_HOUSE_1',
              },
              {
                evidence: 'Максим и Алина брат и сестра.',
                relationType: 'брат/сестра',
                sourceRefSlug: 'CH_MAKSIM_1',
                strength: 60,
                targetRefSlug: 'CH_ALINA_1',
              },
            ],
          });
        } else {
          const profileIndex = Math.floor((sendIndex - 4) / 2);
          const relation = normalizedRelations[profileIndex];

          if (relation && (sendIndex - 4) % 2 === 0) {
            content = [
              `${relation.summary}`,
              `Динамика: ${relation.dynamics}.`,
              `Напряжение: ${relation.tension}.`,
            ].join('\n');
          } else if (relation) {
            content = JSON.stringify({
              tool: 'relations.normalize_profile',
              summary: 'Связь нормализована.',
              relation,
            });
          }
        }

        return {
          assistantMessage: message({
            content,
            id: `assistant-group-relations-pipeline-${sendIndex}`,
            orderIndex: sendIndex,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-group-relations-${sendIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-group-relations-pipeline-${sendIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи групп',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText(
        'Добавить Максим (CH_MAKSIM_1) -> Семья Максима (GR_FAMILY_1): член семьи',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Алина (CH_ALINA_1) -> Семья Максима (GR_FAMILY_1): член семьи',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Дэн (CH_DEN_1) -> Компания местных друзей (GR_LOCAL_FRIENDS_1): лидер компании',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Семья Максима (GR_FAMILY_1) -> Компания местных друзей (GR_LOCAL_FRIENDS_1): приезжие и местные дети',
      ),
    ).toBeChecked();
    expect(within(dialog).queryByText('Дом бабушки')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Максим -> Алина')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    const relationToolPromptTexts = collectStoryHubToolPromptTexts({
      chatRuntimeSendMessage,
      sessionsUpdate,
    });
    const membershipPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: group_membership_audit'),
      ) ?? '';
    const groupToGroupPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: group_to_group_audit'),
      ) ?? '';
    const candidateValidationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('relations.validate_candidates'),
      ) ?? '';

    expect(membershipPrompt).toMatch(/персонаж ↔ группа/iu);
    expect(membershipPrompt).toMatch(/Матрица персонаж.*группа/iu);
    expect(membershipPrompt).toMatch(/Максим.*Семья Максима|Семья Максима.*Максим/iu);
    expect(membershipPrompt).toMatch(/Дэн.*Компания местных друзей|Компания местных друзей.*Дэн/iu);
    expect(groupToGroupPrompt).toMatch(/группа ↔ группа/iu);
    expect(groupToGroupPrompt).toMatch(/Матрица групп/iu);
    expect(groupToGroupPrompt).toMatch(/Семья Максима.*Компания местных друзей/iu);
    expect(candidateValidationPrompt).toMatch(/Режим тула связей: groups/iu);
    expect(candidateValidationPrompt).toMatch(/sourceRefSlug/iu);
    expect(candidateValidationPrompt).not.toMatch(/sourceEntityId|targetEntityId/iu);
    expect(candidateValidationPrompt).toMatch(/group_membership_audit/iu);
    expect(candidateValidationPrompt).toMatch(/group_to_group_audit/iu);
    expect(candidateValidationPrompt).not.toMatch(/social_relations/iu);
    expect(
      chatRuntimeSendMessage.mock.calls.every(([input]) => input.contextMode === 'stateless'),
    ).toBe(true);
    await waitFor(() => {
      expect(storyCodexCreateRelation).toHaveBeenCalledTimes(normalizedRelations.length);
    });
    expect(storyCodexCreateRelation.mock.calls.map(([input]) => input)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'член семьи',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'group-family',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'лидер компании',
          sourceEntityId: 'character-den',
          targetEntityId: 'group-local-friends',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'приезжие и местные дети',
          sourceEntityId: 'group-family',
          targetEntityId: 'group-local-friends',
        }),
      ]),
    );
    expect(
      storyCodexCreateRelation.mock.calls.some(
        ([input]) =>
          input.sourceEntityId === 'group-family' && input.targetEntityId === 'location-house',
      ),
    ).toBe(false);
    expect(screen.getByText(`Создано связей: ${normalizedRelations.length}`)).toBeInTheDocument();
  });

  it('extracts character/group-to-location draft relations through the location binding tool', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      refSlug: 'CH_MAKSIM_1',
      summary: '12 лет, приезжает на лето к бабушке с дедушкой.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      refSlug: 'CH_ALINA_1',
      summary: '14 лет, старшая сестра Максима.',
    });
    const grandma = storyCodexEntity({
      attributes: { name: 'Бабушка' },
      id: 'character-grandma',
      kindId: 'character',
      label: 'Бабушка',
      projectId: 'project-1',
      refSlug: 'CH_GRANDMA_1',
      summary: 'хозяйка дома, где дети проводят лето.',
    });
    const family = storyCodexEntity({
      attributes: { name: 'Семья Максима' },
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья Максима',
      projectId: 'project-1',
      refSlug: 'GR_FAMILY_1',
      summary: 'приезжие дети и старшие родственники.',
    });
    const house = storyCodexEntity({
      attributes: { name: 'Дом бабушки и дедушки' },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки и дедушки',
      projectId: 'project-1',
      refSlug: 'LOC_HOUSE_1',
      summary: 'главная летняя база Максима и Алины.',
    });
    const village = storyCodexEntity({
      attributes: { name: 'Деревня' },
      id: 'location-village',
      kindId: 'location',
      label: 'Деревня',
      projectId: 'project-1',
      refSlug: 'LOC_VILLAGE_1',
      summary: 'небольшая деревня летних каникул.',
    });
    const forest = storyCodexEntity({
      attributes: { name: 'Лес' },
      id: 'location-forest',
      kindId: 'location',
      label: 'Лес',
      projectId: 'project-1',
      refSlug: 'LOC_FOREST_1',
      summary: 'лес за околицей, где скрыта старая тайна.',
    });
    const meadow = storyCodexEntity({
      attributes: { name: 'Поляна' },
      id: 'location-meadow',
      kindId: 'location',
      label: 'Поляна',
      projectId: 'project-1',
      refSlug: 'LOC_MEADOW_1',
      summary: 'поляна в лесу рядом с тайной.',
    });
    const secretCanon = storyCodexEntity({
      attributes: { name: 'Секрет деревни' },
      id: 'rule-secret',
      kindId: 'rule',
      label: 'Секрет деревни',
      projectId: 'project-1',
      refSlug: 'RULE_SECRET_1',
      summary: 'старый секрет связан с лесом.',
    });
    const normalizedRelations = [
      {
        dynamics: 'летнее проживание; стартовая точка сцен; семейный быт',
        evidence: 'Максим каждый год приезжает в деревню к бабушке с дедушкой.',
        relationType: 'живет летом',
        sourceEntityId: 'character-maxim',
        strength: 75,
        summary: 'Максим проводит лето в доме бабушки и дедушки.',
        targetEntityId: 'location-house',
        tension: 'дом становится местом семейного напряжения',
      },
      {
        dynamics: 'летнее проживание; семейная база; попытка сохранить близость',
        evidence: 'Алина приезжает вместе с Максимом к бабушке с дедушкой.',
        relationType: 'живет летом',
        sourceEntityId: 'character-alina',
        strength: 75,
        summary: 'Алина проводит лето в доме бабушки и дедушки.',
        targetEntityId: 'location-house',
        tension: '',
      },
      {
        dynamics: 'домашний очаг; хозяйка; постоянное присутствие',
        evidence: 'Дети приезжают к бабушке с дедушкой.',
        relationType: 'хозяйка дома',
        sourceEntityId: 'character-grandma',
        strength: 80,
        summary: 'Бабушка связана с домом как хозяйка.',
        targetEntityId: 'location-house',
        tension: '',
      },
      {
        dynamics: 'летняя база семьи; место сна, еды и стартовых сцен',
        evidence: 'Дом бабушки и дедушки - база летних каникул.',
        relationType: 'летняя база',
        sourceEntityId: 'group-family',
        strength: 70,
        summary: 'Дом бабушки и дедушки является летней базой семьи.',
        targetEntityId: 'location-house',
        tension: '',
      },
    ] as const;
    const relationReferenceById = new Map([
      ['character-maxim', 'CH_MAKSIM_1'],
      ['character-alina', 'CH_ALINA_1'],
      ['character-grandma', 'CH_GRANDMA_1'],
      ['group-family', 'GR_FAMILY_1'],
      ['location-house', 'LOC_HOUSE_1'],
      ['location-village', 'LOC_VILLAGE_1'],
      ['location-forest', 'LOC_FOREST_1'],
      ['location-meadow', 'LOC_MEADOW_1'],
      ['rule-secret', 'RULE_SECRET_1'],
    ]);
    let createdRelationIndex = 0;
    const storyCodexCreateRelation = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createRelation'>,
      ): Promise<IpcResponse<'storyCodex:createRelation'>> => {
        createdRelationIndex += 1;

        return storyCodexRelation({
          attributes: input.attributes ?? {},
          id: `generated-location-relation-${createdRelationIndex}`,
          projectId: input.projectId,
          reachJson: input.reachJson ?? { all: true, holders: [] },
          relationType: input.relationType,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
        });
      },
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: [
            'Максим и Алина каждый год приезжают в деревню к бабушке с дедушкой.',
            'Дом бабушки и дедушки становится базой летних каникул.',
            'За околицей есть лес, а в лесу поляна, связанная со старым секретом деревни.',
          ].join('\n'),
        },
      }),
      sessionsValue: [],
      storyCodexCreateRelation,
      storyCodexEntitiesValue: [
        maxim,
        alina,
        grandma,
        family,
        house,
        village,
        forest,
        meadow,
        secretCanon,
      ],
      chatRuntimeSendMessage: async (input) => {
        sendIndex += 1;
        let content = '{}';

        if (sendIndex === 1) {
          content = [
            'entity_location_relations',
            '- Максим -> Дом бабушки и дедушки: живет летом',
            '- Алина -> Дом бабушки и дедушки: живет летом',
            '- Бабушка -> Дом бабушки и дедушки: хозяйка дома',
            '- Семья Максима -> Дом бабушки и дедушки: летняя база',
          ].join('\n');
        } else if (sendIndex === 2) {
          content = JSON.stringify({
            tool: 'relations.validate_candidates',
            summary: 'Собрал привязки персонажей и групп к локациям.',
            candidates: [
              ...normalizedRelations.map((relation) => ({
                evidence: relation.evidence,
                relationType: relation.relationType,
                sourceRefSlug:
                  relationReferenceById.get(relation.sourceEntityId) ?? relation.sourceEntityId,
                strength: relation.strength,
                targetRefSlug:
                  relationReferenceById.get(relation.targetEntityId) ?? relation.targetEntityId,
              })),
              {
                evidence: 'Дом бабушки находится в деревне.',
                relationType: 'находится в деревне',
                sourceRefSlug: 'LOC_HOUSE_1',
                strength: 55,
                targetRefSlug: 'LOC_VILLAGE_1',
              },
              {
                evidence: 'Секрет деревни связан с лесом.',
                relationType: 'объясняет локацию',
                sourceRefSlug: 'RULE_SECRET_1',
                strength: 45,
                targetRefSlug: 'LOC_FOREST_1',
              },
              {
                evidence: 'Максим и Алина брат и сестра.',
                relationType: 'брат/сестра',
                sourceRefSlug: 'CH_MAKSIM_1',
                strength: 60,
                targetRefSlug: 'CH_ALINA_1',
              },
            ],
          });
        } else {
          const profileIndex = Math.floor((sendIndex - 3) / 2);
          const relation = normalizedRelations[profileIndex];

          if (relation && (sendIndex - 3) % 2 === 0) {
            content = [
              `${relation.summary}`,
              `Динамика: ${relation.dynamics}.`,
              `Напряжение: ${relation.tension}.`,
            ].join('\n');
          } else if (relation) {
            content = JSON.stringify({
              tool: 'relations.normalize_profile',
              summary: 'Связь нормализована.',
              relation,
            });
          }
        }

        return {
          assistantMessage: message({
            content,
            id: `assistant-location-relations-pipeline-${sendIndex}`,
            orderIndex: sendIndex,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-location-relations-${sendIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-location-relations-pipeline-${sendIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Максим' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи персонажей/групп с локациями',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText(
        'Добавить Максим (CH_MAKSIM_1) -> Дом бабушки и дедушки (LOC_HOUSE_1): живет летом',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Семья Максима (GR_FAMILY_1) -> Дом бабушки и дедушки (LOC_HOUSE_1): летняя база',
      ),
    ).toBeChecked();
    expect(within(dialog).queryByText('Дом бабушки и дедушки -> Деревня')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Секрет деревни -> Лес')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Максим -> Алина')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    const relationToolPromptTexts = collectStoryHubToolPromptTexts({
      chatRuntimeSendMessage,
      sessionsUpdate,
    });
    const entityLocationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: entity_location_relations'),
      ) ?? '';
    const locationTopologyPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: location_topology'),
      ) ?? '';
    const candidateValidationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('relations.validate_candidates'),
      ) ?? '';

    expect(entityLocationPrompt).toMatch(/персонаж\/группа ↔ локация/iu);
    expect(entityLocationPrompt).toMatch(/Матрица персонаж\/группа.*локация/iu);
    expect(entityLocationPrompt).toMatch(/Максим.*Дом бабушки и дедушки/iu);
    expect(entityLocationPrompt).toMatch(/Семья Максима.*Дом бабушки и дедушки/iu);
    expect(locationTopologyPrompt).toBe('');
    expect(candidateValidationPrompt).toMatch(/Режим тула связей: entity-locations/iu);
    expect(candidateValidationPrompt).toMatch(/entity_location_relations/iu);
    expect(candidateValidationPrompt).toMatch(/только персонаж\/группа ↔ локация/iu);
    expect(candidateValidationPrompt).not.toMatch(/location_topology/iu);
    expect(
      chatRuntimeSendMessage.mock.calls.every(([input]) => input.contextMode === 'stateless'),
    ).toBe(true);
    await waitFor(() => {
      expect(storyCodexCreateRelation).toHaveBeenCalledTimes(normalizedRelations.length);
    });
    expect(storyCodexCreateRelation.mock.calls.map(([input]) => input)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'живет летом',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'location-house',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'летняя база',
          sourceEntityId: 'group-family',
          targetEntityId: 'location-house',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'хозяйка дома',
          sourceEntityId: 'character-grandma',
          targetEntityId: 'location-house',
        }),
      ]),
    );
    expect(
      storyCodexCreateRelation.mock.calls.some(
        ([input]) =>
          input.sourceEntityId === 'rule-secret' && input.targetEntityId === 'location-forest',
      ),
    ).toBe(false);
    expect(
      storyCodexCreateRelation.mock.calls.some(
        ([input]) =>
          input.sourceEntityId === 'location-house' && input.targetEntityId === 'location-village',
      ),
    ).toBe(false);
    expect(screen.getByText(`Создано связей: ${normalizedRelations.length}`)).toBeInTheDocument();
  });

  it('extracts location-to-location draft relations through the topology tool', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      refSlug: 'CH_MAKSIM_1',
      summary: '12 лет, приезжает на лето к бабушке с дедушкой.',
    });
    const house = storyCodexEntity({
      attributes: { name: 'Дом бабушки и дедушки' },
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки и дедушки',
      projectId: 'project-1',
      refSlug: 'LOC_HOUSE_1',
      summary: 'главная летняя база Максима и Алины.',
    });
    const village = storyCodexEntity({
      attributes: { name: 'Деревня' },
      id: 'location-village',
      kindId: 'location',
      label: 'Деревня',
      projectId: 'project-1',
      refSlug: 'LOC_VILLAGE_1',
      summary: 'небольшая деревня летних каникул.',
    });
    const forest = storyCodexEntity({
      attributes: { name: 'Лес' },
      id: 'location-forest',
      kindId: 'location',
      label: 'Лес',
      projectId: 'project-1',
      refSlug: 'LOC_FOREST_1',
      summary: 'лес за околицей, где скрыта старая тайна.',
    });
    const meadow = storyCodexEntity({
      attributes: { name: 'Поляна' },
      id: 'location-meadow',
      kindId: 'location',
      label: 'Поляна',
      projectId: 'project-1',
      refSlug: 'LOC_MEADOW_1',
      summary: 'поляна в лесу рядом с тайной.',
    });
    const secretCanon = storyCodexEntity({
      attributes: { name: 'Секрет деревни' },
      id: 'rule-secret',
      kindId: 'rule',
      label: 'Секрет деревни',
      projectId: 'project-1',
      refSlug: 'RULE_SECRET_1',
      summary: 'старый секрет связан с лесом.',
    });
    const normalizedRelations = [
      {
        dynamics: 'дом расположен внутри деревенского пространства',
        evidence: 'Дети приезжают в деревню к бабушке с дедушкой.',
        relationType: 'находится в деревне',
        sourceEntityId: 'location-house',
        strength: 55,
        summary: 'Дом бабушки и дедушки находится в деревне.',
        targetEntityId: 'location-village',
        tension: '',
      },
      {
        dynamics: 'поляна является частью лесного маршрута',
        evidence: 'В черновике есть лес и поляна в лесу.',
        relationType: 'часть леса',
        sourceEntityId: 'location-meadow',
        strength: 50,
        summary: 'Поляна находится внутри леса.',
        targetEntityId: 'location-forest',
        tension: '',
      },
    ] as const;
    const relationReferenceById = new Map([
      ['character-maxim', 'CH_MAKSIM_1'],
      ['location-house', 'LOC_HOUSE_1'],
      ['location-village', 'LOC_VILLAGE_1'],
      ['location-forest', 'LOC_FOREST_1'],
      ['location-meadow', 'LOC_MEADOW_1'],
      ['rule-secret', 'RULE_SECRET_1'],
    ]);
    let createdRelationIndex = 0;
    const storyCodexCreateRelation = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createRelation'>,
      ): Promise<IpcResponse<'storyCodex:createRelation'>> => {
        createdRelationIndex += 1;

        return storyCodexRelation({
          attributes: input.attributes ?? {},
          id: `generated-location-topology-relation-${createdRelationIndex}`,
          projectId: input.projectId,
          reachJson: input.reachJson ?? { all: true, holders: [] },
          relationType: input.relationType,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
        });
      },
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: [
            'Максим и Алина каждый год приезжают в деревню к бабушке с дедушкой.',
            'Дом бабушки и дедушки становится базой летних каникул.',
            'За околицей есть лес, а в лесу поляна, связанная со старым секретом деревни.',
          ].join('\n'),
        },
      }),
      sessionsValue: [],
      storyCodexCreateRelation,
      storyCodexEntitiesValue: [maxim, house, village, forest, meadow, secretCanon],
      chatRuntimeSendMessage: async (input) => {
        sendIndex += 1;
        let content = '{}';

        if (sendIndex === 1) {
          content = [
            'location_topology',
            '- Дом бабушки и дедушки -> Деревня: находится в деревне',
            '- Поляна -> Лес: часть леса',
          ].join('\n');
        } else if (sendIndex === 2) {
          content = JSON.stringify({
            tool: 'relations.validate_candidates',
            summary: 'Собрал связи между локациями.',
            candidates: [
              ...normalizedRelations.map((relation) => ({
                evidence: relation.evidence,
                relationType: relation.relationType,
                sourceRefSlug:
                  relationReferenceById.get(relation.sourceEntityId) ?? relation.sourceEntityId,
                strength: relation.strength,
                targetRefSlug:
                  relationReferenceById.get(relation.targetEntityId) ?? relation.targetEntityId,
              })),
              {
                evidence: 'Максим живет летом в доме бабушки.',
                relationType: 'живет летом',
                sourceRefSlug: 'CH_MAKSIM_1',
                strength: 75,
                targetRefSlug: 'LOC_HOUSE_1',
              },
              {
                evidence: 'Секрет деревни связан с лесом.',
                relationType: 'объясняет локацию',
                sourceRefSlug: 'RULE_SECRET_1',
                strength: 45,
                targetRefSlug: 'LOC_FOREST_1',
              },
            ],
          });
        } else {
          const profileIndex = Math.floor((sendIndex - 3) / 2);
          const relation = normalizedRelations[profileIndex];

          if (relation && (sendIndex - 3) % 2 === 0) {
            content = [
              `${relation.summary}`,
              `Динамика: ${relation.dynamics}.`,
              `Напряжение: ${relation.tension}.`,
            ].join('\n');
          } else if (relation) {
            content = JSON.stringify({
              tool: 'relations.normalize_profile',
              summary: 'Связь нормализована.',
              relation,
            });
          }
        }

        return {
          assistantMessage: message({
            content,
            id: `assistant-location-topology-pipeline-${sendIndex}`,
            orderIndex: sendIndex,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-location-topology-${sendIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-location-topology-pipeline-${sendIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи между локациями',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText(
        'Добавить Дом бабушки и дедушки (LOC_HOUSE_1) -> Деревня (LOC_VILLAGE_1): находится в деревне',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Поляна (LOC_MEADOW_1) -> Лес (LOC_FOREST_1): часть леса',
      ),
    ).toBeChecked();
    expect(within(dialog).queryByText('Максим -> Дом бабушки')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Секрет деревни -> Лес')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    const relationToolPromptTexts = collectStoryHubToolPromptTexts({
      chatRuntimeSendMessage,
      sessionsUpdate,
    });
    const entityLocationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: entity_location_relations'),
      ) ?? '';
    const locationTopologyPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: location_topology'),
      ) ?? '';
    const candidateValidationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('relations.validate_candidates'),
      ) ?? '';

    expect(entityLocationPrompt).toBe('');
    expect(locationTopologyPrompt).toMatch(/локация ↔ локация/iu);
    expect(locationTopologyPrompt).toMatch(/Матрица локаций/iu);
    expect(locationTopologyPrompt).toMatch(/Дом бабушки и дедушки.*Деревня/iu);
    expect(locationTopologyPrompt).toMatch(/Лес.*Поляна|Поляна.*Лес/iu);
    expect(candidateValidationPrompt).toMatch(/Режим тула связей: location-topology/iu);
    expect(candidateValidationPrompt).toMatch(/location_topology/iu);
    expect(candidateValidationPrompt).toMatch(/только локация ↔ локация/iu);
    expect(candidateValidationPrompt).not.toMatch(/entity_location_relations/iu);
    expect(
      chatRuntimeSendMessage.mock.calls.every(([input]) => input.contextMode === 'stateless'),
    ).toBe(true);
    await waitFor(() => {
      expect(storyCodexCreateRelation).toHaveBeenCalledTimes(normalizedRelations.length);
    });
    expect(storyCodexCreateRelation.mock.calls.map(([input]) => input)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'находится в деревне',
          sourceEntityId: 'location-house',
          targetEntityId: 'location-village',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'часть леса',
          sourceEntityId: 'location-meadow',
          targetEntityId: 'location-forest',
        }),
      ]),
    );
    expect(
      storyCodexCreateRelation.mock.calls.some(
        ([input]) =>
          input.sourceEntityId === 'character-maxim' && input.targetEntityId === 'location-house',
      ),
    ).toBe(false);
    expect(screen.getByText(`Создано связей: ${normalizedRelations.length}`)).toBeInTheDocument();
  });

  it('extracts canon-to-entity draft relations through the canon relation tool', async () => {
    const maxim = storyCodexEntity({
      attributes: { name: 'Максим' },
      id: 'character-maxim',
      kindId: 'character',
      label: 'Максим',
      projectId: 'project-1',
      refSlug: 'CH_MAKSIM_1',
      summary: '12 лет, главный герой летних каникул.',
    });
    const alina = storyCodexEntity({
      attributes: { name: 'Алина' },
      id: 'character-alina',
      kindId: 'character',
      label: 'Алина',
      projectId: 'project-1',
      refSlug: 'CH_ALINA_1',
      summary: 'старшая сестра Максима.',
    });
    const locals = storyCodexEntity({
      attributes: { name: 'Коренные жители' },
      id: 'group-locals',
      kindId: 'faction',
      label: 'Коренные жители',
      projectId: 'project-1',
      refSlug: 'GR_LOCALS_1',
      summary: 'жители деревни, знающие старую традицию.',
    });
    const forest = storyCodexEntity({
      attributes: { name: 'Лес' },
      id: 'location-forest',
      kindId: 'location',
      label: 'Лес',
      projectId: 'project-1',
      refSlug: 'LOC_FOREST_1',
      summary: 'лес за околицей, где скрыта старая тайна.',
    });
    const meadow = storyCodexEntity({
      attributes: { name: 'Поляна' },
      id: 'location-meadow',
      kindId: 'location',
      label: 'Поляна',
      projectId: 'project-1',
      refSlug: 'LOC_MEADOW_1',
      summary: 'место старого обряда.',
    });
    const secretCanon = storyCodexEntity({
      attributes: { name: 'Секрет деревни' },
      id: 'rule-secret',
      kindId: 'rule',
      label: 'Секрет деревни',
      projectId: 'project-1',
      refSlug: 'RULE_SECRET_1',
      summary: 'в деревне существует тайная традиция жертвоприношения древнему богу.',
    });
    const parentsStayCanon = storyCodexEntity({
      attributes: { name: 'Родители остаются в городе' },
      id: 'rule-parents-stay',
      kindId: 'rule',
      label: 'Родители остаются в городе',
      projectId: 'project-1',
      refSlug: 'RULE_PARENTS_STAY_1',
      summary: 'родители Максима и Алины не едут в деревню.',
    });
    const normalizedRelations = [
      {
        dynamics: 'тайна задает скрытую опасность леса и объясняет местные запреты',
        evidence: 'В деревне есть секрет, старая традиция жертвоприношения древнему богу.',
        relationType: 'объясняет тайну локации',
        sourceEntityId: 'rule-secret',
        strength: 65,
        summary: 'Секрет деревни объясняет, почему лес выглядит опасной зоной истории.',
        targetEntityId: 'location-forest',
        tension: 'лес кажется обычным местом, но хранит старый ритуальный подтекст',
      },
      {
        dynamics: 'коренные жители знают больше приезжих и скрывают традицию',
        evidence: 'Об этом знают только коренные жители деревни.',
        relationType: 'знают тайную традицию',
        sourceEntityId: 'rule-secret',
        strength: 75,
        summary: 'Секрет деревни связан с коренными жителями как с носителями знания.',
        targetEntityId: 'group-locals',
        tension: 'молчание местных отделяет их от приезжих детей',
      },
      {
        dynamics: 'дети остаются без родителей и вынуждены действовать самостоятельно',
        evidence: 'Родители брата с сестрой в деревню не едут.',
        relationType: 'фиксирует самостоятельность героя',
        sourceEntityId: 'character-maxim',
        strength: 40,
        summary: 'Факт отсутствия родителей ограничивает стартовую ситуацию Максима.',
        targetEntityId: 'rule-parents-stay',
        tension: 'ответственность и свобода оказываются на детях',
      },
    ] as const;
    const relationReferenceById = new Map([
      ['character-maxim', 'CH_MAKSIM_1'],
      ['character-alina', 'CH_ALINA_1'],
      ['group-locals', 'GR_LOCALS_1'],
      ['location-forest', 'LOC_FOREST_1'],
      ['location-meadow', 'LOC_MEADOW_1'],
      ['rule-secret', 'RULE_SECRET_1'],
      ['rule-parents-stay', 'RULE_PARENTS_STAY_1'],
    ]);
    let createdRelationIndex = 0;
    const storyCodexCreateRelation = vi.fn(
      async (
        input: IpcRequest<'storyCodex:createRelation'>,
      ): Promise<IpcResponse<'storyCodex:createRelation'>> => {
        createdRelationIndex += 1;

        return storyCodexRelation({
          attributes: input.attributes ?? {},
          id: `generated-canon-relation-${createdRelationIndex}`,
          projectId: input.projectId,
          reachJson: input.reachJson ?? { all: true, holders: [] },
          relationType: input.relationType,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
        });
      },
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: [
            'Максим и Алина едут в деревню к бабушке с дедушкой.',
            'Родители брата с сестрой в деревню не едут.',
            'В деревне есть секрет: старая традиция жертвоприношения древнему богу.',
            'Об этом знают только коренные жители деревни.',
            'Секрет связан с лесом и поляной за околицей.',
          ].join('\n'),
        },
      }),
      sessionsValue: [],
      storyCodexCreateRelation,
      storyCodexEntitiesValue: [
        maxim,
        alina,
        locals,
        forest,
        meadow,
        secretCanon,
        parentsStayCanon,
      ],
      chatRuntimeSendMessage: async (input) => {
        sendIndex += 1;
        let content = '{}';

        if (sendIndex === 1) {
          content = [
            'canon_relations',
            '- Секрет деревни -> Лес: объясняет тайну локации',
            '- Секрет деревни -> Коренные жители: знают тайную традицию',
            '- Максим -> Родители остаются в городе: фиксирует самостоятельность героя',
            '- Максим -> Алина: брат/сестра',
          ].join('\n');
        } else if (sendIndex === 2) {
          content = JSON.stringify({
            tool: 'relations.validate_candidates',
            summary: 'Собрал связи канона с существующими сущностями.',
            candidates: [
              ...normalizedRelations.map((relation) => ({
                evidence: relation.evidence,
                relationType: relation.relationType,
                sourceRefSlug:
                  relationReferenceById.get(relation.sourceEntityId) ?? relation.sourceEntityId,
                strength: relation.strength,
                targetRefSlug:
                  relationReferenceById.get(relation.targetEntityId) ?? relation.targetEntityId,
              })),
              {
                evidence: 'Максим и Алина брат и сестра.',
                relationType: 'брат/сестра',
                sourceRefSlug: 'CH_MAKSIM_1',
                strength: 80,
                targetRefSlug: 'CH_ALINA_1',
              },
            ],
          });
        } else {
          const profileIndex = Math.floor((sendIndex - 3) / 2);
          const relation = normalizedRelations[profileIndex];

          if (relation && (sendIndex - 3) % 2 === 0) {
            content = [
              `${relation.summary}`,
              `Динамика: ${relation.dynamics}.`,
              `Напряжение: ${relation.tension}.`,
            ].join('\n');
          } else if (relation) {
            content = JSON.stringify({
              tool: 'relations.normalize_profile',
              summary: 'Связь нормализована.',
              relation,
            });
          }
        }

        return {
          assistantMessage: message({
            content,
            id: `assistant-canon-relations-pipeline-${sendIndex}`,
            orderIndex: sendIndex,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-canon-relations-${sendIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-canon-relations-pipeline-${sendIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи канона',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('Выбор кандидатов')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText(
        'Добавить Секрет деревни (RULE_SECRET_1) -> Лес (LOC_FOREST_1): объясняет тайну локации',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Секрет деревни (RULE_SECRET_1) -> Коренные жители (GR_LOCALS_1): знают тайную традицию',
      ),
    ).toBeChecked();
    expect(
      within(dialog).getByLabelText(
        'Добавить Максим (CH_MAKSIM_1) -> Родители остаются в городе (RULE_PARENTS_STAY_1): фиксирует самостоятельность героя',
      ),
    ).toBeChecked();
    expect(within(dialog).queryByText('Максим -> Алина')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить с выбранными' }));
    expect(await within(dialog).findByText('Проверка перед добавлением')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить выбранных' }));

    const relationToolPromptTexts = collectStoryHubToolPromptTexts({
      chatRuntimeSendMessage,
      sessionsUpdate,
    });
    const canonPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('Категория прохода: canon_relations'),
      ) ?? '';
    const candidateValidationPrompt =
      relationToolPromptTexts.find((systemPrompt) =>
        systemPrompt.includes('relations.validate_candidates'),
      ) ?? '';

    expect(canonPrompt).toMatch(/Матрица канон.*сущность/iu);
    expect(canonPrompt).toMatch(/Секрет деревни.*Лес/iu);
    expect(canonPrompt).toMatch(/Секрет деревни.*Коренные жители/iu);
    expect(canonPrompt).toMatch(
      /Родители остаются в городе.*Максим|Максим.*Родители остаются в городе/iu,
    );
    expect(candidateValidationPrompt).toMatch(/Режим тула связей: canon/iu);
    expect(candidateValidationPrompt).toMatch(/canon_relations/iu);
    expect(candidateValidationPrompt).toMatch(/sourceRefSlug или targetRefSlug.*канон/iu);
    expect(candidateValidationPrompt).not.toMatch(/sourceEntityId|targetEntityId/iu);
    expect(
      chatRuntimeSendMessage.mock.calls.every(([input]) => input.contextMode === 'stateless'),
    ).toBe(true);
    await waitFor(() => {
      expect(storyCodexCreateRelation).toHaveBeenCalledTimes(normalizedRelations.length);
    });
    expect(storyCodexCreateRelation.mock.calls.map(([input]) => input)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'объясняет тайну локации',
          sourceEntityId: 'rule-secret',
          targetEntityId: 'location-forest',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'знают тайную традицию',
          sourceEntityId: 'rule-secret',
          targetEntityId: 'group-locals',
        }),
        expect.objectContaining({
          projectId: 'project-1',
          relationType: 'фиксирует самостоятельность героя',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'rule-parents-stay',
        }),
      ]),
    );
    expect(
      storyCodexCreateRelation.mock.calls.some(
        ([input]) =>
          input.sourceEntityId === 'character-maxim' && input.targetEntityId === 'character-alina',
      ),
    ).toBe(false);
    expect(screen.getByText(`Создано связей: ${normalizedRelations.length}`)).toBeInTheDocument();
  });

  it('keeps larger canon relation prompts within the session prompt limit', async () => {
    const longCanonSummary =
      'принятый факт ограничивает поведение, объясняет скрытый конфликт и помогает ассистентам не переписать базовую установку';
    const longEntitySummary =
      'участвует в летних сценах, связан с семейным конфликтом и может быть затронут несколькими фактами канона';
    const characters = Array.from({ length: 10 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Персонаж канона ${index + 1}` },
        id: `character-canon-large-${index + 1}`,
        kindId: 'character',
        label: `Персонаж канона ${index + 1}`,
        projectId: 'project-1',
        summary: longEntitySummary,
      }),
    );
    const groups = Array.from({ length: 4 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Группа канона ${index + 1}` },
        id: `group-canon-large-${index + 1}`,
        kindId: 'faction',
        label: `Группа канона ${index + 1}`,
        projectId: 'project-1',
        summary: longEntitySummary,
      }),
    );
    const locations = Array.from({ length: 8 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Локация канона ${index + 1}` },
        id: `location-canon-large-${index + 1}`,
        kindId: 'location',
        label: `Локация канона ${index + 1}`,
        projectId: 'project-1',
        summary: longEntitySummary,
      }),
    );
    const canonFacts = Array.from({ length: 14 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Канон ${index + 1}` },
        id: `rule-canon-large-${index + 1}`,
        kindId: 'rule',
        label: `Канон ${index + 1}`,
        projectId: 'project-1',
        summary: longCanonSummary,
      }),
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      projectValue: project({
        title: 'Большой канон',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown:
            'В деревне есть много принятых правил, запретов, семейных установок и скрытых традиций, влияющих на героев, группы и места.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [...characters, ...groups, ...locations, ...canonFacts],
      chatRuntimeSendMessage: async (input) => {
        sendIndex += 1;

        return {
          assistantMessage: message({
            content:
              sendIndex === 2
                ? JSON.stringify({
                    tool: 'relations.validate_candidates',
                    summary: 'Проверено.',
                    candidates: [],
                  })
                : 'SKIP: проверочный проход для большого canon prompt.',
            id: `assistant-large-canon-relations-${sendIndex}`,
            orderIndex: sendIndex,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-large-canon-relations-${sendIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-large-canon-relations-${sendIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи канона',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('AI не подтвердил новых связей.')).toBeInTheDocument();

    const sessionPromptLengths = sessionsUpdate.mock.calls
      .map(([input]) => input.settings.prompts?.systemPrompt?.length ?? 0)
      .filter((length) => length > 0);
    const promptTexts = collectStoryHubToolPromptTexts({
      chatRuntimeSendMessage,
      sessionsUpdate,
    });

    expect(Math.max(...sessionPromptLengths)).toBeLessThanOrEqual(30000);
    expect(
      Math.max(...chatRuntimeSendMessage.mock.calls.map(([input]) => input.content.length)),
    ).toBeLessThanOrEqual(30000);
    expect(promptTexts.some((text) => text.includes('Матрица канон ↔ сущность'))).toBe(true);
    expect(promptTexts.some((text) => text.includes('Канон 14'))).toBe(true);
  });

  it('keeps larger location relation prompts within the session prompt limit', async () => {
    const longActorSummary =
      'регулярно бывает в деревне; связан с летними сценами; может использовать дом как базу';
    const longLocationSummary =
      'важная точка карты; участвует в маршрутах, быте и повторяющихся летних сценах';
    const characters = Array.from({ length: 10 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Персонаж ${index + 1}` },
        id: `character-large-${index + 1}`,
        kindId: 'character',
        label: `Персонаж ${index + 1}`,
        projectId: 'project-1',
        summary: longActorSummary,
      }),
    );
    const groups = Array.from({ length: 4 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Группа ${index + 1}` },
        id: `group-large-${index + 1}`,
        kindId: 'faction',
        label: `Группа ${index + 1}`,
        projectId: 'project-1',
        summary: longActorSummary,
      }),
    );
    const locations = Array.from({ length: 12 }, (_, index) =>
      storyCodexEntity({
        attributes: { name: `Локация ${index + 1}` },
        id: `location-large-${index + 1}`,
        kindId: 'location',
        label: `Локация ${index + 1}`,
        projectId: 'project-1',
        summary: longLocationSummary,
      }),
    );
    let sendIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      projectValue: project({
        title: 'Большая карта',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown:
            'Персонажи каждое лето приезжают в деревню, живут в доме, ходят к реке, в лес и на поляну.',
        },
      }),
      sessionsValue: [],
      storyCodexEntitiesValue: [...characters, ...groups, ...locations],
      chatRuntimeSendMessage: async (input) => {
        sendIndex += 1;

        return {
          assistantMessage: message({
            content:
              sendIndex === 2
                ? JSON.stringify({
                    tool: 'relations.validate_candidates',
                    summary: 'Проверено.',
                    candidates: [],
                  })
                : 'SKIP: проверочный проход для большого prompt.',
            id: `assistant-large-location-relations-${sendIndex}`,
            orderIndex: sendIndex,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-large-location-relations-${sendIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-large-location-relations-${sendIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Инструменты связей' })).getByRole(
        'button',
        {
          name: 'Создать связи персонажей/групп с локациями',
        },
      ),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Создание связей из черновика',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));

    expect(await within(dialog).findByText('AI не подтвердил новых связей.')).toBeInTheDocument();

    const promptLengths = sessionsUpdate.mock.calls
      .map(([input]) => input.settings.prompts?.systemPrompt?.length ?? 0)
      .filter((length) => length > 0);

    expect(Math.max(...promptLengths)).toBeLessThanOrEqual(30000);
    expect(
      Math.max(...chatRuntimeSendMessage.mock.calls.map(([input]) => input.content.length)),
    ).toBeLessThanOrEqual(30000);
  });

  it('focuses inactive Story Hub nodes by switching to their layer first', async () => {
    const nika = storyCodexEntity({
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });
    const lighthouse = storyCodexEntity({
      id: 'location-lighthouse-house',
      kindId: 'location',
      label: 'Дом у маяка',
      summary: 'точка летних каникул и семейных тайн.',
    });

    await renderProjectRoute({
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
      storyCodexEntitiesValue: [nika, lighthouse],
    });

    const nikaNode = await screen.findByRole('button', { name: 'Ника' });
    const lighthouseNode = screen.getByRole('button', { name: 'Дом у маяка' });

    expect(nikaNode).toHaveAttribute('data-active-layer', 'true');
    expect(lighthouseNode).toHaveAttribute('data-active-layer', 'false');

    fireEvent.click(lighthouseNode);

    expect(screen.getByRole('button', { name: 'Показать слой локаций' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Дом у маяка' })).toHaveAttribute(
      'data-active-layer',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Ника' })).toHaveAttribute(
      'data-active-layer',
      'false',
    );
    expect(
      screen.queryByRole('complementary', { name: 'Быстрый просмотр ноды' }),
    ).not.toBeInTheDocument();
  });

  it('opens and closes a quick node sidebar from the Story Hub canvas', async () => {
    const nika = storyCodexEntity({
      id: 'character-nika',
      label: 'Ника',
      summary: '13 лет, ищет тайный ход в старом доме.',
    });

    await renderProjectRoute({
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
      storyCodexEntitiesValue: [nika],
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Ника' }));

    const inspector = screen.getByRole('complementary', { name: 'Быстрый просмотр ноды' });

    expect(within(inspector).getByRole('heading', { name: 'Ника' })).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: 'Сводка' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(inspector).getByRole('tab', { name: 'AI' })).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: 'Тулы' })).toBeInTheDocument();
    expect(
      within(inspector).getByRole('button', { name: 'Открыть экран персонажа' }),
    ).toBeInTheDocument();
    expect(
      within(inspector).getByRole('button', { name: 'Спросить AI по этой ноде' }),
    ).toBeInTheDocument();

    fireEvent.click(within(inspector).getByRole('button', { name: 'Закрыть быстрый просмотр' }));

    expect(
      screen.queryByRole('complementary', { name: 'Быстрый просмотр ноды' }),
    ).not.toBeInTheDocument();
  });

  it('opens a dedicated character editor from the Story Hub and saves a real codex character', async () => {
    const maxim = storyCodexEntity({
      attributes: {
        age: '12 лет',
        appearance:
          'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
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

    const maximNode = await screen.findByRole('button', { name: 'Максим' });
    await waitFor(() => {
      expect(maximNode).toHaveAttribute('data-active-layer', 'true');
    });
    fireEvent.click(maximNode);
    fireEvent.click(
      within(await screen.findByRole('complementary', { name: 'Быстрый просмотр ноды' })).getByRole(
        'button',
        { name: 'Открыть экран персонажа' },
      ),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/characters/character-maxim',
      );
    });
    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    expect(
      await screen.findByText('Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1)'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Максим (CH_MAKSIM_1) -> Неизвестная сущность'),
    ).toBeInTheDocument();
    expect(screen.queryByText('missing-internal-location')).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Цели' }), {
      target: { value: 'помириться с сестрой; не признавать это напрямую' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Манеры' }), {
      target: { value: 'колючие шутки; быстро смущается когда его слышат' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить персонажа' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-maxim',
        label: 'Максим',
        summary: '12 лет, прячет обиду за иронией.',
        visibility: 'assistant-visible',
        attributeVisibility: {},
        attributes: expect.objectContaining({
          sourceNodeId: 'character-maxim',
          name: 'Максим',
          age: '12 лет',
          appearance:
            'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
          goals: 'помириться с сестрой; не признавать это напрямую',
          manners: 'колючие шутки; быстро смущается когда его слышат',
          storyCharacterProfileVersion: 2,
        }),
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();
  });

  it('opens a dedicated location editor from the Story Hub and saves a real codex location', async () => {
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Показать слой локаций' }));
    fireEvent.click(screen.getByRole('button', { name: 'Дом бабушки' }));
    fireEvent.click(
      within(await screen.findByRole('complementary', { name: 'Быстрый просмотр ноды' })).getByRole(
        'button',
        { name: 'Открыть экран локации' },
      ),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/locations/location-house',
      );
    });
    expect(await screen.findByRole('heading', { name: 'Дом бабушки' })).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'visual' }), {
      target: { value: 'старый деревянный дом; широкая веранда; яблони у забора' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'secrets' }), {
      target: { value: 'подпол под кухней; старый ключ за наличником' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить локацию' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'location-house',
        label: 'Дом бабушки',
        summary: 'Деревянный дом с верандой и база летних каникул.',
        visibility: 'assistant-visible',
        attributes: expect.objectContaining({
          atmosphere: 'уютное лето; скрытая тревога',
          name: 'Дом бабушки',
          secrets: 'подпол под кухней; старый ключ за наличником',
          storyLocationProfileVersion: 1,
          type: 'дом; семейная база',
          visual: 'старый деревянный дом; широкая веранда; яблони у забора',
        }),
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();
  });

  it('opens a dedicated group editor and saves a real faction codex entity', async () => {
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
      initialEntries: ['/projects/project-1/story/groups/faction-family'],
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

    fireEvent.change(screen.getByRole('textbox', { name: 'conflicts' }), {
      target: { value: 'Максим спорит с Алиной; взрослые скрывают старую ссору' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить группу' }));

    await waitFor(() => {
      expect(storyCodexUpdateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'faction-family',
        label: 'Семья Максимовых',
        summary: 'Семья, вокруг которой собирается летняя история.',
        visibility: 'assistant-visible',
        attributes: expect.objectContaining({
          conflicts: 'Максим спорит с Алиной; взрослые скрывают старую ссору',
          members_summary: 'Максим; Алина; бабушка',
          name: 'Семья Максимовых',
          role: 'летняя семья; источник давления и заботы',
          sourceNodeId: 'faction-family',
          storyGroupProfileVersion: 1,
          type: 'семья',
        }),
      });
    });
    // Регрессия сноса статусной модели: легаси-ключ из БД не должен переписываться при сохранении.
    expect(storyCodexUpdateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty(
      'profileStatus',
    );
    expect(storyCodexCreateEntity).not.toHaveBeenCalled();
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Настроить поля профиля' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        '/projects/project-1/story/profile-fields/faction',
      );
    });
  });

  it('archives a group from the dedicated group editor after confirmation', async () => {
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
      initialEntries: ['/projects/project-1/story/groups/faction-family'],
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
    fireEvent.click(screen.getByRole('button', { name: 'Вывести группу из игры' }));

    const dialog = await screen.findByRole('dialog', { name: 'Вывести группу из игры?' });

    expect(within(dialog).getByText('Семья Максимовых')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вывести из игры' }));

    await waitFor(() => {
      expect(storyCodexArchiveEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'faction-family',
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('archives a character from the dedicated character editor after confirmation', async () => {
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
      initialEntries: ['/projects/project-1/story/characters/character-maxim'],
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
    fireEvent.click(screen.getByRole('button', { name: 'Вывести персонажа из игры' }));

    const dialog = await screen.findByRole('dialog', { name: 'Вывести персонажа из игры?' });

    expect(within(dialog).getByText('Максим')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вывести из игры' }));

    await waitFor(() => {
      expect(storyCodexArchiveEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-maxim',
      });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('renders only enabled character profile fields from the project schema', async () => {
    const storyCodexListProfileFields = vi.fn(
      async (input: IpcRequest<'storyCodex:listProfileFields'>) =>
        [
          storyProfileField({
            id: 'field-age',
            key: 'age',
            label: 'Возраст',
            storagePath: 'attributes.age',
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
      initialEntries: ['/projects/project-1/story/characters/character-maxim'],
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
            age: '12 лет',
            goals: 'найти общий язык с сестрой',
            name: 'Максим',
          },
        }),
      ],
      storyCodexListProfileFields,
    });

    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: 'Возраст' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: 'Цели' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Внешность' })).not.toBeInTheDocument();
    expect(storyCodexListProfileFields).toHaveBeenCalledWith({
      projectId: 'project-1',
      kindId: 'character',
    });
  });

  it('lets the character assistant propose profile changes without duplicating age in appearance', async () => {
    const {
      chatRuntimeSendMessage,
      projectAiChatsGetSettings,
      projectAiChatsUpdateSettings,
      sessionsCreate,
      sessionsUpdate,
    } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/characters/character-maxim'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Черновик про Максима, Алину и дом бабушки.',
        },
      }),
      projectAiChatSettingsValue: projectAiChatSettings({
        chatKey: 'story-character-character-maxim',
        chatModelId: 'model-chat',
        providerId: 'provider-local',
        temperature: 0.7,
        topP: 1,
      }),
      providerModelsValue: [
        providerModel({ id: 'model-chat', displayName: 'Local Chat' }),
        providerModel({ id: 'model-fast', displayName: 'Fast Character' }),
      ],
      sessionsValue: [],
      storyCodexEntitiesValue: [
        storyCodexEntity({
          attributes: {
            age: '12 лет',
            appearance:
              'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
            name: 'Максим',
          },
        }),
      ],
      chatRuntimeSendMessage: async (input) => ({
        assistantMessage: message({
          content: JSON.stringify({
            tool: 'character.propose_profile_patch',
            summary: 'Уточнил профиль Максима.',
            age: '12 лет',
            appearance: '12 лет; худощавое телосложение; русые взъерошенные волосы; карие глаза',
            goals: 'помириться с сестрой; доказать самостоятельность',
          }),
          id: 'assistant-character-tool-message',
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

    expect(await screen.findByRole('textbox', { name: 'Внешность' })).toHaveValue(
      'худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок',
    );
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          title: 'Ассистент персонажа: Максим (CH_MAKSIM_1)',
          settings: expect.objectContaining({
            storyCharacterAssistant: expect.objectContaining({
              characterId: 'character-maxim',
              kind: 'character-assistant',
              version: 1,
            }),
          }),
        }),
      );
    });
    expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
      projectId: 'project-1',
      chatKey: 'story-character-character-maxim',
    });
    expect(within(drawer).queryByRole('tab', { name: 'Обсудить' })).not.toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Провайдер')).not.toBeInTheDocument();

    fireEvent.click(
      within(drawer).getByRole('button', {
        name: 'Текущая модель: Local Provider / Local Chat',
      }),
    );
    const settingsDialog = await screen.findByRole('dialog', {
      name: 'Настройки AI ассистента',
    });

    fireEvent.click(within(settingsDialog).getByRole('button', { name: 'Креатив' }));
    fireEvent.change(within(settingsDialog).getByLabelText('Модель'), {
      target: { value: 'model-fast' },
    });
    fireEvent.change(within(settingsDialog).getByRole('spinbutton', { name: 'Температура' }), {
      target: { value: '0.35' },
    });
    fireEvent.change(within(settingsDialog).getByRole('spinbutton', { name: 'Top P' }), {
      target: { value: '0.82' },
    });

    await waitFor(() => {
      expect(projectAiChatsUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          chatKey: 'story-character-character-maxim',
          providerId: 'provider-local',
          chatModelId: 'model-fast',
          temperature: 0.35,
          topP: 0.82,
          settings: expect.objectContaining({
            frequencyPenalty: 0.3,
            maxTokens: 6144,
            presencePenalty: 0.4,
            repeatPenalty: 1.08,
            samplingPreset: 'custom',
            topK: 100,
          }),
        }),
      );
    });
    fireEvent.click(within(settingsDialog).getByRole('button', { name: 'Готово' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Настройки AI ассистента' }),
      ).not.toBeInTheDocument();
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Уточни внешность и цель Максима' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Работай в одном чате'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Возраст всегда пиши только в поле age'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Не используй вложенные arguments, patch, profile'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('SD-friendly visual prompt'),
        },
      },
    });
    const characterAssistantPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt ?? '')
        .find((systemPrompt) => systemPrompt.includes('Текущая карточка персонажа:')) ?? '';

    expect(characterAssistantPrompt).toContain('"displayName": "Максим (CH_MAKSIM_1)"');
    expect(characterAssistantPrompt).toContain('"refSlug": "CH_MAKSIM_1"');
    expect(characterAssistantPrompt).not.toContain('"id": "character-maxim"');
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Уточни внешность и цель Максима',
        runtimeSettings: {
          providerId: 'provider-local',
          chatModelId: 'model-fast',
          frequencyPenalty: 0.3,
          maxTokens: 6144,
          presencePenalty: 0.4,
          repeatPenalty: 1.08,
          temperature: 0.35,
          topK: 100,
          topP: 0.82,
        },
      }),
    );

    const proposal = await screen.findByRole('region', {
      name: 'Предложенные правки профиля персонажа',
    });

    expect(within(proposal).getByText('Уточнил профиль Максима.')).toBeInTheDocument();
    expect(within(proposal).getByText('appearance')).toBeInTheDocument();
    expect(within(proposal).getByText('goals')).toBeInTheDocument();
    expect(within(drawer).getByText('Предложены правки в профиле персонажа.')).toBeInTheDocument();

    fireEvent.click(within(proposal).getByRole('button', { name: 'Принять поле appearance' }));

    expect(screen.getByRole('textbox', { name: 'Внешность' })).toHaveValue(
      'худощавое телосложение; русые взъерошенные волосы; карие глаза',
    );
    expect(screen.getByRole('textbox', { name: 'Возраст' })).toHaveValue('12 лет');
  });

  it('uses the entity ref label instead of a source id for blank character assistant titles', async () => {
    const { sessionsCreate } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/characters/character-maxim'],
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
            name: '',
            sourceNodeId: 'character-maxim-source',
          },
        }),
      ],
    });

    expect(await screen.findByRole('heading', { name: 'Максим' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          title: 'Ассистент персонажа: Максим (CH_MAKSIM_1)',
          settings: expect.objectContaining({
            storyCharacterAssistant: expect.objectContaining({
              characterId: 'character-maxim-source',
            }),
          }),
        }),
      );
    });
    expect(sessionsCreate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('character-maxim-source'),
      }),
    );
  });

  it('lets the location assistant propose profile changes through flat tool calls', async () => {
    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        initialEntries: ['/projects/project-1/story/locations/location-house'],
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: 'Дом бабушки — деревянный дом с верандой.',
          },
        }),
        projectAiChatSettingsValue: projectAiChatSettings({
          chatKey: 'story-location-location-house',
          chatModelId: 'model-chat',
          providerId: 'provider-local',
          temperature: 0.7,
          topP: 1,
        }),
        sessionsValue: [],
        storyCodexEntitiesValue: [
          storyCodexEntity({
            attributes: {
              atmosphere: 'уютное лето',
              name: 'Дом бабушки',
              type: 'дом; семейная база',
              visual: 'старый деревянный дом; веранда',
            },
            id: 'location-house',
            kindId: 'location',
            label: 'Дом бабушки',
            refSlug: 'LC_DOM_BABUSHKI_1',
            summary: 'Деревянный дом с верандой.',
          }),
        ],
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
            id: 'location-visual',
            key: 'visual',
            kindId: 'location',
            label: 'Визуал',
            storagePath: 'attributes.visual',
            sortOrder: 40,
            valueFormat: 'sd_visual_tags',
          }),
          storyProfileField({
            id: 'location-atmosphere',
            key: 'atmosphere',
            kindId: 'location',
            label: 'Атмосфера',
            storagePath: 'attributes.atmosphere',
            sortOrder: 50,
            valueFormat: 'compact_tags',
          }),
        ],
        chatRuntimeSendMessage: async (input) => ({
          assistantMessage: message({
            content: JSON.stringify({
              tool: 'location.propose_profile_patch',
              summary: 'Уточнил визуал дома бабушки.',
              visual: 'старый деревянный дом; широкая веранда; облупившаяся голубая краска',
              atmosphere: 'летнее тепло; тревожный семейный подтекст',
            }),
            id: 'assistant-location-tool-message',
            orderIndex: 1,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: 'run-location-1',
          userMessage: message({
            content: input.content,
            id: 'user-location-message',
            role: 'user',
            sessionId: input.sessionId,
          }),
        }),
      });

    expect(await screen.findByRole('heading', { name: 'Дом бабушки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          title: 'Ассистент локации: Дом бабушки (LC_DOM_BABUSHKI_1)',
          settings: expect.objectContaining({
            storyLocationAssistant: expect.objectContaining({
              kind: 'location-assistant',
              locationId: 'location-house',
              version: 1,
            }),
          }),
        }),
      );
    });
    expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
      projectId: 'project-1',
      chatKey: 'story-location-location-house',
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Сделай визуал дома пригодным для SD' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Работай в одном чате'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Не используй вложенные arguments, patch, profile'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('SD-friendly location visual prompt'),
        },
      },
    });
    const locationAssistantPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt ?? '')
        .find((systemPrompt) => systemPrompt.includes('Текущая карточка локации:')) ?? '';

    expect(locationAssistantPrompt).toContain('"displayName": "Дом бабушки (LC_DOM_BABUSHKI_1)"');
    expect(locationAssistantPrompt).toContain('"refSlug": "LC_DOM_BABUSHKI_1"');
    expect(locationAssistantPrompt).not.toContain('"id": "location-house"');
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Сделай визуал дома пригодным для SD',
      }),
    );

    const proposal = await screen.findByRole('region', {
      name: 'Предложенные правки профиля локации',
    });

    expect(within(proposal).getByText('Уточнил визуал дома бабушки.')).toBeInTheDocument();
    expect(within(proposal).getByText('visual')).toBeInTheDocument();
    expect(within(proposal).getByText('atmosphere')).toBeInTheDocument();
    expect(within(drawer).getByText('Предложены правки в профиле локации.')).toBeInTheDocument();

    fireEvent.click(within(proposal).getByRole('button', { name: 'Принять поле visual' }));

    expect(screen.getByRole('textbox', { name: 'visual' })).toHaveValue(
      'старый деревянный дом; широкая веранда; облупившаяся голубая краска',
    );
    expect(screen.getByRole('textbox', { name: 'atmosphere' })).toHaveValue('уютное лето');
  });

  it('lets the group assistant propose profile changes through flat tool calls', async () => {
    const { chatRuntimeSendMessage, projectAiChatsGetSettings, sessionsCreate, sessionsUpdate } =
      await renderProjectRoute({
        initialEntries: ['/projects/project-1/story/groups/faction-family'],
        projectValue: project({
          title: 'Тихий город',
          type: 'interactive-story',
          storySetup: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: 'Семья Максимовых держится вместе, но спорит из-за старой тайны.',
          },
        }),
        projectAiChatSettingsValue: projectAiChatSettings({
          chatKey: 'story-group-faction-family',
          chatModelId: 'model-chat',
          providerId: 'provider-local',
          temperature: 0.7,
          topP: 1,
        }),
        sessionsValue: [],
        storyCodexEntitiesValue: [
          storyCodexEntity({
            attributes: {
              members_summary: 'Максим; Алина; бабушка',
              name: 'Семья Максимовых',
              role: 'семейный центр истории',
              type: 'семья',
            },
            id: 'faction-family',
            kindId: 'faction',
            label: 'Семья Максимовых',
            refSlug: 'GR_SEMYA_1',
            summary: 'Семья, вокруг которой собирается летняя история.',
          }),
        ],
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
            id: 'group-dynamics',
            key: 'dynamics',
            kindId: 'faction',
            label: 'Динамика',
            storagePath: 'attributes.dynamics',
            sortOrder: 50,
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
        chatRuntimeSendMessage: async (input) => ({
          assistantMessage: message({
            content: JSON.stringify({
              tool: 'group.propose_profile_patch',
              summary: 'Уточнил динамику семьи.',
              dynamics: 'теплая забота; скрытая иерархия; дети проверяют границы',
              conflicts: ['старая семейная тайна', 'спор Максима и Алины'],
            }),
            id: 'assistant-group-tool-message',
            orderIndex: 1,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: 'run-group-1',
          userMessage: message({
            content: input.content,
            id: 'user-group-message',
            role: 'user',
            sessionId: input.sessionId,
          }),
        }),
      });

    expect(await screen.findByRole('heading', { name: 'Семья Максимовых' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          title: 'Ассистент группы: Семья Максимовых (GR_SEMYA_1)',
          settings: expect.objectContaining({
            storyGroupAssistant: expect.objectContaining({
              groupId: 'faction-family',
              kind: 'group-assistant',
              version: 1,
            }),
          }),
        }),
      );
    });
    expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
      projectId: 'project-1',
      chatKey: 'story-group-faction-family',
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Заполни динамику и конфликты семьи' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('можешь обсуждать группу обычным текстом'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Tool group.propose_profile_patch'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Не используй вложенные arguments, patch, profile'),
        },
      },
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('compact tag-list через "; "'),
        },
      },
    });
    const groupAssistantPrompt =
      sessionsUpdate.mock.calls
        .map(([input]) => input.settings.prompts?.systemPrompt ?? '')
        .find((systemPrompt) => systemPrompt.includes('Текущая карточка группы:')) ?? '';

    expect(groupAssistantPrompt).toContain('"displayName": "Семья Максимовых (GR_SEMYA_1)"');
    expect(groupAssistantPrompt).toContain('"refSlug": "GR_SEMYA_1"');
    expect(groupAssistantPrompt).not.toContain('"id": "faction-family"');
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Заполни динамику и конфликты семьи',
      }),
    );

    const proposal = await screen.findByRole('region', {
      name: 'Предложенные правки профиля группы',
    });

    expect(within(proposal).getByText('Уточнил динамику семьи.')).toBeInTheDocument();
    expect(within(proposal).getByText('dynamics')).toBeInTheDocument();
    expect(within(proposal).getByText('conflicts')).toBeInTheDocument();
    expect(within(drawer).getByText('Предложены правки в профиле группы.')).toBeInTheDocument();

    fireEvent.click(within(proposal).getByRole('button', { name: 'Принять поле conflicts' }));

    expect(screen.getByRole('textbox', { name: 'conflicts' })).toHaveValue(
      'старая семейная тайна; спор Максима и Алины',
    );
    expect(screen.getByRole('textbox', { name: 'dynamics' })).toHaveValue('');
  });

  it('opens the story draft screen from the hub without showing draft text inline', async () => {
    const { router } = await renderProjectRoute({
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

  it('opens and saves the story parameters screen from the hub', async () => {
    const { projectsUpdateStoryParameters, router } = await renderProjectRoute({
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

    expect(await screen.findByRole('heading', { name: 'Пульт истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть параметры истории' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/story/parameters');
    });
    expect(await screen.findByRole('heading', { name: 'Параметры истории' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Драма/u })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Эротика/u })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Жанровая динамика' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Драма/u }));
    fireEvent.click(screen.getByRole('button', { name: /Медленный/u }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Правило рассказчика' }), {
      target: { value: 'Не нагнетать хоррор без сюжетного триггера.' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Заметки к параметрам истории' }), {
      target: { value: 'Не давить хоррором, держать семейный конфликт.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить параметры' }));

    await waitFor(() => {
      expect(projectsUpdateStoryParameters).toHaveBeenCalledWith({
        projectId: 'project-1',
        parameters: expect.objectContaining({
          genreDynamics: expect.objectContaining({
            narratorRule: 'Не нагнетать хоррор без сюжетного триггера.',
          }),
          genres: ['Слайс-оф-лайф', 'Драма'],
          notes: 'Не давить хоррором, держать семейный конфликт.',
          pace: 'Медленный',
        }),
      });
    });
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();
  });

  it('uses an assistant proposal to extract story parameters from the draft', async () => {
    const toolContent = JSON.stringify({
      tool: 'story_parameters.propose_patch',
      summary: 'Черновик задает семейную мистику с медленным темпом.',
      patch: {
        genres: ['Драма', 'Мистика'],
        toneTags: ['Тревожный', 'Меланхоличный'],
        pace: 'Медленный',
        perspective: 'third-person-limited',
        detailLevel: 'dense',
        agencyMode: 'guided',
        rating: 'teen',
        genreDynamics: {
          baseline: 'Семейная драма держится в бытовом реализме.',
          narratorRule: 'Не включать мистику без следов в текущей сцене.',
        },
        notes: 'Семейный конфликт важнее хоррора.',
      },
    });
    const {
      chatRuntimeSendMessage,
      projectAiChatsGetSettings,
      projectsUpdateStoryParameters,
      sessionsCreate,
      sessionsUpdate,
    } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/parameters'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown:
            'Максим и Алина приезжают в дом бабушки. Старые семейные тайны тревожат их сильнее, чем сама деревня.',
        },
      }),
      sessionsValue: [],
      chatRuntimeSendMessage: async (input) => ({
        assistantMessage: message({
          content: toolContent,
          id: 'assistant-message',
          orderIndex: 1,
          role: 'assistant',
          sessionId: input.sessionId,
        }),
        runId: 'run-parameters',
        userMessage: message({
          content: input.content,
          id: 'user-message',
          role: 'user',
          sessionId: input.sessionId,
        }),
      }),
    });

    expect(await screen.findByRole('heading', { name: 'Параметры истории' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Драма/u })).toBeInTheDocument();
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-side-drawer-open', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-side-drawer-open', 'true');
    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          title: 'Ассистент параметров истории',
          settings: expect.objectContaining({
            storyParametersAssistant: expect.objectContaining({
              kind: 'story-parameters-assistant',
              version: 1,
            }),
          }),
        }),
      );
    });
    expect(projectAiChatsGetSettings).toHaveBeenCalledWith({
      projectId: 'project-1',
      chatKey: 'story-parameters',
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Вытащи параметры из черновика' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('story_parameters.propose_patch'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Старые семейные тайны'),
        },
      },
    });
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-new',
      content: 'Вытащи параметры из черновика',
      runtimeSettings: {
        providerId: 'provider-local',
        chatModelId: 'model-chat',
        temperature: 0.7,
        topP: 1,
      },
    });

    const proposal = await screen.findByRole('region', {
      name: 'Предложенные параметры истории',
    });
    expect(
      within(proposal).getByText('Черновик задает семейную мистику с медленным темпом.'),
    ).toBeInTheDocument();
    fireEvent.click(within(proposal).getByRole('button', { name: 'Принять все' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить параметры' }));

    await waitFor(() => {
      expect(projectsUpdateStoryParameters).toHaveBeenCalledWith({
        projectId: 'project-1',
        parameters: expect.objectContaining({
          agencyMode: 'guided',
          detailLevel: 'dense',
          genres: ['Драма', 'Мистика'],
          notes: 'Семейный конфликт важнее хоррора.',
          pace: 'Медленный',
          toneTags: ['Тревожный', 'Меланхоличный'],
          genreDynamics: expect.objectContaining({
            baseline: 'Семейная драма держится в бытовом реализме.',
            narratorRule: 'Не включать мистику без следов в текущей сцене.',
          }),
        }),
      });
    });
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

  it('lets the profile field assistant update the shared edit form', async () => {
    const { chatRuntimeSendMessage, storyCodexUpdateProfileField } = await renderProjectRoute({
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
      chatRuntimeSendMessage: async (input) => ({
        assistantMessage: message({
          content: JSON.stringify({
            tool: 'profile_field.propose_create',
            arguments: {
              summary: 'Поле лучше описывать как харизму.',
              field: {
                description: 'Как быстро персонаж вызывает симпатию у окружающих.',
                fieldType: 'select',
                key: 'charisma_level',
                label: 'Уровень харизмы',
                promptHint: 'Выбери один или несколько устойчивых уровней харизмы.',
                settings: { options: ['низкий', 'средний', 'высокий'] },
                valueFormat: 'enum_many',
              },
            },
          }),
          id: 'assistant-message',
          orderIndex: 1,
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

    expect(
      await screen.findByRole('heading', { name: 'Редактирование поля: Персонажи' }),
    ).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'AI ассистент' }));
    const drawer = await screen.findByRole('complementary', {
      name: 'AI ассистент редактирования поля',
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Переделай поле в харизму с вариантами' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Переделай поле в харизму с вариантами',
        }),
      );
    });
    expect(await screen.findByDisplayValue('Уровень харизмы')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Ключ поля' })).toHaveValue('attractiveness_level');
    expect(await screen.findByRole('textbox', { name: 'Варианты выбора' })).toHaveValue(
      'низкий\nсредний\nвысокий',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить поле профиля' }));

    await waitFor(() => {
      expect(storyCodexUpdateProfileField).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Как быстро персонаж вызывает симпатию у окружающих.',
          fieldId: 'field-attractiveness',
          fieldType: 'select',
          label: 'Уровень харизмы',
          promptHint: 'Выбери один или несколько устойчивых уровней харизмы.',
          settings: { options: ['низкий', 'средний', 'высокий'] },
          valueFormat: 'enum_many',
        }),
      );
    });
    expect(storyCodexUpdateProfileField.mock.calls.at(-1)?.[0]).not.toHaveProperty('key');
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
        defaultVisibility: 'public',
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

  it('lets the profile field assistant fill the separate create form', async () => {
    const { chatRuntimeSendMessage, storyCodexCreateProfileField } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/profile-fields/character/create'],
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
      chatRuntimeSendMessage: async (input) => ({
        assistantMessage: message({
          content: JSON.stringify({
            tool: 'profile_field.propose_create',
            arguments: {
              summary: 'Нужно поле для выбора боевого стиля.',
              field: {
                description: 'Как персонаж решает конфликт.',
                fieldType: 'select',
                key: 'combat_style',
                label: 'Боевой стиль',
                promptHint: 'Выбери один устойчивый стиль.',
                settings: { options: ['Фехтование', 'Магия'] },
                valueFormat: 'enum_one',
              },
            },
          }),
          id: 'assistant-message',
          orderIndex: 1,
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

    expect(
      await screen.findByRole('heading', { name: 'Создание поля: Персонажи' }),
    ).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'AI ассистент' }));
    const drawer = await screen.findByRole('complementary', {
      name: 'AI ассистент создания поля',
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Нужно поле для боевого стиля' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(chatRuntimeSendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Нужно поле для боевого стиля',
        }),
      );
    });
    expect(await screen.findByDisplayValue('Боевой стиль')).toBeInTheDocument();
    expect(screen.getByDisplayValue('combat_style')).toBeInTheDocument();
    expect(screen.getByLabelText('Для пола')).toHaveValue('all');
    expect(await screen.findByRole('textbox', { name: 'Варианты выбора' })).toHaveValue(
      'Фехтование\nМагия',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Создать поле профиля' }));

    await waitFor(() => {
      expect(storyCodexCreateProfileField).toHaveBeenCalledWith(
        expect.objectContaining({
          fieldType: 'select',
          key: 'combat_style',
          label: 'Боевой стиль',
          settings: { options: ['Фехтование', 'Магия'] },
          valueFormat: 'enum_one',
        }),
      );
    });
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

  it('creates a persistent draft assistant session and sends assistant messages', async () => {
    const {
      chatRuntimeSendMessage,
      messagesListPage,
      projectAiChatsGetSettings,
      sessionsCreate,
      sessionsUpdate,
    } = await renderProjectRoute({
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
    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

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
    expect(within(drawer).queryByRole('tab', { name: 'Обсудить' })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('tab', { name: 'Править' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Помоги усилить завязку' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Обсуждай Markdown-канвас'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('не вызывай draft.propose_patch'),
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

    await renderProjectRoute({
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

  it('runs draft quick proofreading through the patch proposal pipeline', async () => {
    const originalDraft = 'Дед Имун хранит таины.';
    const revisedDraft = 'Дед Иван хранит тайны.';
    let draftAssistantSendCallIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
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
      chatRuntimeSendMessage: async (input) => {
        const callIndex = draftAssistantSendCallIndex;
        draftAssistantSendCallIndex += 1;
        const assistantContent =
          callIndex === 0
            ? revisedDraft
            : JSON.stringify({
                tool: 'draft.propose_patch',
                summary: 'Исправил орфографию и подозрительную замену имени.',
                revisedMarkdown: revisedDraft,
              });

        return {
          assistantMessage: message({
            content: assistantContent,
            id: `assistant-message-${callIndex}`,
            orderIndex: 1,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-${callIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-message-${callIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('textbox', { name: 'Markdown черновика' })).toHaveValue(
      originalDraft,
    );
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    expect(await within(drawer).findByRole('button', { name: 'Орфография' })).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Орфография' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('строгий форматтер tool-call'),
          },
        },
      });
    });
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Исправь орфографию'),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.stringContaining('Исправь орфографию'),
        runtimeSettings: expect.objectContaining({
          temperature: 0.1,
          topP: 0.85,
        }),
      }),
    );

    const diff = await screen.findByRole('region', { name: 'Предложенные правки черновика' });

    expect(
      within(diff).getByText('Исправил орфографию и подозрительную замену имени.'),
    ).toBeInTheDocument();
    expect(within(diff).getByText(`- ${originalDraft}`)).toBeInTheDocument();
    expect(within(diff).getByText(`+ ${revisedDraft}`)).toBeInTheDocument();
  });

  it('runs draft extraction suitability as a report instead of a patch', async () => {
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
      initialEntries: ['/projects/project-1/story/draft'],
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: 'Максим и Алина приезжают в деревню, но места и связи пока не описаны.',
        },
      }),
      sessionsValue: [],
      chatRuntimeSendMessage: async (input) => ({
        assistantMessage: message({
          content:
            'Извлекаемость: средняя. Персонажи есть, но локации, группы и связи нужно уточнить.',
          id: 'assistant-message',
          orderIndex: 1,
          role: 'assistant',
          sessionId: input.sessionId,
        }),
        runId: 'run-extractability',
        userMessage: message({
          content: input.content,
          id: 'user-message',
          role: 'user',
          sessionId: input.sessionId,
        }),
      }),
    });

    expect(await screen.findByRole('heading', { name: 'Черновик истории' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    fireEvent.click(await within(drawer).findByRole('button', { name: 'Извлекаемость' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('Обсуждай Markdown-канвас'),
          },
        },
      });
    });
    expect(chatRuntimeSendMessage).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-new',
      content: expect.stringContaining('насколько черновик подходит под извлечение данных'),
      runtimeSettings: {
        providerId: 'provider-local',
        chatModelId: 'model-chat',
        temperature: 0.7,
        topP: 1,
      },
    });
    expect(await within(drawer).findByText(/Извлекаемость: средняя/u)).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Предложенные правки черновика' }),
    ).not.toBeInTheDocument();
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
    const { chatRuntimeRegenerateAssistantMessage, sessionsUpdate } = await renderProjectRoute({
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
            systemPrompt: expect.stringContaining('Обсуждай Markdown-канвас'),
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
    const { sessionsCreate, sessionsDelete } = await renderProjectRoute({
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
    let draftAssistantSendCallIndex = 0;
    const { chatRuntimeSendMessage, sessionsUpdate } = await renderProjectRoute({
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
      chatRuntimeSendMessage: async (input) => {
        const callIndex = draftAssistantSendCallIndex;
        draftAssistantSendCallIndex += 1;
        const assistantContent =
          callIndex === 0
            ? JSON.stringify({
                intent: 'patch',
                instruction: 'Добавить Старосте древние тайны.',
              })
            : callIndex === 1
              ? revisedDraft
              : JSON.stringify({
                  tool: 'draft.propose_patch',
                  summary: 'Уточнил роль Старосты.',
                  revisedMarkdown: revisedDraft,
                });

        return {
          assistantMessage: message({
            content: assistantContent,
            id: `assistant-message-${callIndex}`,
            orderIndex: 1,
            role: 'assistant',
            sessionId: input.sessionId,
          }),
          runId: `run-${callIndex}`,
          userMessage: message({
            content: input.content,
            id: `user-message-${callIndex}`,
            role: 'user',
            sessionId: input.sessionId,
          }),
        };
      },
    });

    expect(await screen.findByRole('textbox', { name: 'Markdown черновика' })).toHaveValue(
      originalDraft,
    );
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));

    const drawer = await screen.findByRole('complementary', { name: 'AI ассистент' });

    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Сообщение ассистенту' }), {
      target: { value: 'Добавь Старосте древние тайны' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-new',
        settings: {
          prompts: {
            systemPrompt: expect.stringContaining('строгий форматтер tool-call'),
          },
        },
      });
    });
    expect(sessionsUpdate).toHaveBeenCalledWith({
      id: 'session-new',
      settings: {
        prompts: {
          systemPrompt: expect.stringContaining('Результат творческого редактора'),
        },
      },
    });
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: 'Добавь Старосте древние тайны',
        runtimeSettings: expect.objectContaining({
          temperature: 0.1,
          topP: 0.85,
        }),
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.stringContaining('Запрос пользователя: Добавь Старосте древние тайны'),
        runtimeSettings: {
          providerId: 'provider-local',
          chatModelId: 'model-chat',
          temperature: 0.7,
          topP: 1,
        },
      }),
    );
    expect(chatRuntimeSendMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        content: 'Добавь Старосте древние тайны',
        runtimeSettings: expect.objectContaining({
          temperature: 0.1,
          topP: 0.85,
        }),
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
    const { projectAiChatsUpdateSettings } = await renderProjectRoute({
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

    expect(within(drawer).queryByLabelText('Модель')).not.toBeInTheDocument();
    fireEvent.click(
      within(drawer).getByRole('button', {
        name: 'Текущая модель: Local Provider / Local Chat',
      }),
    );
    const settingsDialog = await screen.findByRole('dialog', {
      name: 'Настройки AI ассистента',
    });

    fireEvent.click(within(settingsDialog).getByRole('button', { name: 'Креатив' }));

    await waitFor(() => {
      expect(projectAiChatsUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          chatKey: 'story-draft',
          providerId: 'provider-local',
          chatModelId: 'model-chat',
          temperature: 0.9,
          topP: 0.97,
          settings: expect.objectContaining({
            frequencyPenalty: 0.3,
            maxTokens: 6144,
            presencePenalty: 0.4,
            repeatPenalty: 1.08,
            samplingPreset: 'creative',
            topK: 100,
          }),
        }),
      );
    });

    fireEvent.change(within(settingsDialog).getByLabelText('Модель'), {
      target: { value: 'model-fast' },
    });
    fireEvent.change(within(settingsDialog).getByRole('spinbutton', { name: 'Температура' }), {
      target: { value: '0.35' },
    });
    fireEvent.change(within(settingsDialog).getByRole('spinbutton', { name: 'Top P' }), {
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
          settings: expect.objectContaining({
            samplingPreset: 'custom',
          }),
        }),
      );
    });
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
