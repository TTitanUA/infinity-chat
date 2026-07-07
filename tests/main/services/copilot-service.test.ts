// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type {
  CopilotProposalRow,
  MessageRow,
  ProjectRow,
  ProviderModelRow,
  ProviderRow,
  SessionRow,
  StoryEntityRow,
} from '@main/db/schema';
import type { ProviderAdapter, ProviderAdapterRegistry, ProviderChatCompletionResult } from '@main/providers/types';
import { createCopilotService } from '@main/services/copilot-service';
import type { StoryCodexService } from '@main/services/story-codex-service';
import type { StoryScenesService } from '@main/services/story-scenes-service';
import type { StoryAttributeLibraryService } from '@main/services/story-attribute-library-service';
import type { ProjectsService } from '@main/services/projects-service';

const timestamp = '2026-07-01T10:00:00.000Z';

function projectRow(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: 'story-project-1',
    type: 'interactive-story',
    title: 'Тихий город',
    language: 'ru',
    nsfw: false,
    tags_json: [],
    status: 'active',
    provider_id: 'provider-1',
    chat_model_id: 'chat-model-1',
    embedding_model_id: null,
    reranker_model_id: null,
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    last_opened_at: null,
    ...overrides,
  } as ProjectRow;
}

function threadSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'thread-1',
    project_id: 'story-project-1',
    title: 'Тред соавтора',
    status: 'active',
    settings_json: { kind: 'copilot-thread' },
    story_time_ordinal: null,
    story_time_label: null,
    created_at: timestamp,
    updated_at: timestamp,
    last_message_at: null,
    ...overrides,
  } as SessionRow;
}

function storyEntityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'character-anna',
    project_id: 'story-project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'CH_ANNA_1',
    summary: 'Говорит спокойно.',
    // Легаси-поле БД (снос entity-visibility): StoryEntityRow ещё требует колонку (миграций нет),
    // но рантайм больше не читает это значение.
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: { role: 'соседка', voice: 'quiet' },
    attribute_visibility_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryEntityRow;
}

function proposalRow(overrides: Partial<CopilotProposalRow> = {}): CopilotProposalRow {
  return {
    id: 'proposal-1',
    project_id: 'story-project-1',
    thread_session_id: 'thread-1',
    message_id: null,
    kind: 'entity.patch',
    payload_json: { entityId: 'character-anna' },
    status: 'pending',
    provenance_json: {},
    applied_at: null,
    error: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as CopilotProposalRow;
}

function providerRow(overrides: Partial<ProviderRow> = {}): ProviderRow {
  return {
    id: 'provider-1',
    name: 'Mock provider',
    kind: 'mock',
    base_url: null,
    enabled: true,
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as ProviderRow;
}

function providerModelRow(overrides: Partial<ProviderModelRow> = {}): ProviderModelRow {
  return {
    id: 'chat-model-1',
    provider_id: 'provider-1',
    name: 'mock-chat',
    provider_model_id: 'mock-chat-1',
    display_name: 'Mock Chat',
    model_type: 'chat',
    context_window: 8000,
    tokenizer_profile_json: {},
    settings_json: {},
    supports_streaming: true,
    supports_vision: false,
    supports_embeddings: false,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as ProviderModelRow;
}

// Мок-адаптер с очередью ответов — по образцу tests/main/story/copilot-dispatcher.test.ts /
// copilot-operations-*.test.ts (этап Ф5-A). Каждый вызов completeChat достаёт следующий элемент
// очереди; если очередь пуста — возвращает '{}' (чтобы не падать неожиданно на лишних вызовах).
function adapterReturning(...contents: string[]): { adapter: ProviderAdapter; completeChat: ReturnType<typeof vi.fn> } {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? '{}',
      finishReason: 'stop',
    }),
  );

  return {
    adapter: { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never,
    completeChat,
  };
}

function adapterRegistryFor(adapter: ProviderAdapter): ProviderAdapterRegistry {
  return { get: () => adapter };
}

// In-memory мок сообщений: достаточно append/createStreaming/update/listRecent для sendTurn —
// остальные методы репозитория sendTurn не вызывает.
function createMessagesRepositoryMock() {
  const messages = new Map<string, MessageRow>();
  let orderIndex = 0;

  function messageRow(overrides: Partial<MessageRow>): MessageRow {
    const id = overrides.id ?? `message-${messages.size + 1}`;

    return {
      project_id: 'story-project-1',
      session_id: 'thread-1',
      order_index: orderIndex++,
      role: 'user',
      status: 'complete',
      content: '',
      metadata_json: {},
      token_count: null,
      created_at: timestamp,
      updated_at: timestamp,
      ...overrides,
      id,
    } as MessageRow;
  }

  return {
    messages,
    repo: {
      appendMessage: vi.fn(async (input: { projectId: string; sessionId: string; role: string; content: string; status?: string; metadata?: unknown; tokenCount?: number | null }) => {
        const row = messageRow({
          project_id: input.projectId,
          session_id: input.sessionId,
          role: input.role as MessageRow['role'],
          content: input.content,
          status: (input.status ?? 'complete') as MessageRow['status'],
          metadata_json: (input.metadata ?? {}) as MessageRow['metadata_json'],
          token_count: input.tokenCount ?? null,
        });
        messages.set(row.id, row);

        return row;
      }),
      createStreamingAssistantMessage: vi.fn(async (input: { projectId: string; sessionId: string; metadata?: unknown }) => {
        const row = messageRow({
          project_id: input.projectId,
          session_id: input.sessionId,
          role: 'assistant',
          status: 'streaming',
          content: '',
          metadata_json: (input.metadata ?? {}) as MessageRow['metadata_json'],
        });
        messages.set(row.id, row);

        return row;
      }),
      updateMessage: vi.fn(async (input: { id: string; content?: string; status?: string; metadata?: unknown }) => {
        const existing = messages.get(input.id);

        if (!existing) {
          throw new Error(`Unknown message in mock: ${input.id}`);
        }

        const updated: MessageRow = {
          ...existing,
          ...(input.content === undefined ? {} : { content: input.content }),
          ...(input.status === undefined ? {} : { status: input.status as MessageRow['status'] }),
          ...(input.metadata === undefined ? {} : { metadata_json: input.metadata as MessageRow['metadata_json'] }),
        };
        messages.set(updated.id, updated);

        return updated;
      }),
      listRecentMessages: vi.fn(async (sessionId: string) =>
        [...messages.values()]
          .filter((message) => message.session_id === sessionId)
          .sort((left, right) => left.order_index - right.order_index),
      ),
    },
  };
}

function createRepositoriesMock(
  input: {
    readonly project?: ProjectRow | null;
    readonly sessions?: Map<string, SessionRow>;
    readonly entities?: readonly StoryEntityRow[];
    readonly proposals?: Map<string, CopilotProposalRow>;
    readonly provider?: ProviderRow | null;
    readonly chatModel?: ProviderModelRow | null;
    readonly dispatcherSettingsRow?: unknown;
    readonly executorSettingsRow?: unknown;
    readonly agents?: readonly {
      readonly id: string | null;
      readonly entity_id: string;
      readonly enabled: boolean;
      readonly display_name: string;
      readonly goals_json: unknown;
      readonly boundaries_json: unknown;
      readonly initiative: 'low' | 'med' | 'high';
      readonly voice: 'terse' | 'natural' | 'verbose';
    }[];
    // ensureLibraryScope (снос пикера проектов на /library*): проекты, которые find-first увидит
    // ПОМИМО того, что сам может создать — по умолчанию пусто (значит первый ensureLibraryScope
    // всегда создаёт контейнер).
    readonly allProjects?: readonly ProjectRow[];
    readonly libraryTemplates?: readonly { readonly key: string; readonly label: string; readonly kind_id: string; readonly field_type: string; readonly is_nsfw: boolean; readonly settings_json: unknown }[];
    readonly libraryGroups?: readonly { readonly key: string; readonly label: string; readonly kind_id: string; readonly is_system: boolean }[];
  } = {},
) {
  const sessions = input.sessions ?? new Map<string, SessionRow>([['thread-1', threadSessionRow()]]);
  const proposals = input.proposals ?? new Map<string, CopilotProposalRow>();
  const entities = [...(input.entities ?? [storyEntityRow()])];
  const allProjects = [...(input.allProjects ?? [])];
  const messagesMock = createMessagesRepositoryMock();
  const upsertAgentConfig = vi.fn(async (upsertInput: { projectId: string; entityId: string; config: unknown }) => ({
    id: 'agent-1',
    project_id: upsertInput.projectId,
    entity_id: upsertInput.entityId,
    enabled: (upsertInput.config as { enabled?: boolean }).enabled ?? false,
    display_name: (upsertInput.config as { displayName?: string }).displayName ?? '',
    goals_json: (upsertInput.config as { goals?: string[] }).goals ?? [],
    boundaries_json: (upsertInput.config as { boundaries?: string[] }).boundaries ?? [],
    settings_json: {
      initiative: (upsertInput.config as { initiative?: string }).initiative ?? 'med',
      voice: (upsertInput.config as { voice?: string }).voice ?? 'natural',
    },
    created_at: timestamp,
    updated_at: timestamp,
  }));

  // ensureLibraryScope: listProjects — find-first по маркеру (allProjects + всё, что createProject
  // добавит ниже); createProject — реальная запись в тот же массив (идемпотентность повторного
  // ensureLibraryScope теста проверяется по факту, что createProject вызывается лишь один раз).
  const createProject = vi.fn(
    async (createInput: { title: string; type: string; settings?: unknown }) => {
      const created = projectRow({
        id: `project-${allProjects.length + 1}`,
        title: createInput.title,
        type: createInput.type as ProjectRow['type'],
        settings_json: (createInput.settings ?? {}) as ProjectRow['settings_json'],
      });
      allProjects.push(created);

      return created;
    },
  );
  const projectsRepo = {
    getProject: vi.fn(async () => (input.project === undefined ? projectRow() : input.project)),
    listProjects: vi.fn(async () => [...allProjects]),
    createProject,
  };
  const storyAttributeLibraryRepo = {
    listTemplates: vi.fn(async () => [...(input.libraryTemplates ?? [])]),
  };
  const storyAttributeLibraryGroupsRepo = {
    listGroups: vi.fn(async () => [...(input.libraryGroups ?? [])]),
  };
  const sessionsRepo = {
    getSession: vi.fn(async (id: string) => sessions.get(id) ?? null),
    createSession: vi.fn(
      async (createInput: { projectId: string; title: string; settings?: unknown }) => {
        const created: SessionRow = {
          ...threadSessionRow(),
          id: `thread-${sessions.size + 1}`,
          project_id: createInput.projectId,
          title: createInput.title,
          settings_json: (createInput.settings ?? {}) as SessionRow['settings_json'],
        };
        sessions.set(created.id, created);

        return created;
      },
    ),
    updateSession: vi.fn(
      async (updateInput: {
        id: string;
        settings?: unknown;
        title?: string;
        status?: SessionRow['status'];
      }) => {
        const existing = sessions.get(updateInput.id);

        if (!existing) {
          throw new Error(`Unknown session in mock: ${updateInput.id}`);
        }

        const updated: SessionRow = {
          ...existing,
          ...(updateInput.title === undefined ? {} : { title: updateInput.title }),
          ...(updateInput.status === undefined ? {} : { status: updateInput.status }),
          ...(updateInput.settings === undefined
            ? {}
            : { settings_json: updateInput.settings as SessionRow['settings_json'] }),
        };
        sessions.set(updated.id, updated);

        return updated;
      },
    ),
    listSessions: vi.fn(async (projectId: string) =>
      [...sessions.values()].filter((session) => session.project_id === projectId),
    ),
    deleteSession: vi.fn(async (id: string) => {
      const existing = sessions.get(id) ?? null;
      sessions.delete(id);

      return existing;
    }),
  };
  const storyCodexRepo = {
    listEntities: vi.fn(async () => entities),
  };
  const storyCharacterAgentsRepo = {
    listByProject: vi.fn(async () => [...(input.agents ?? [])]),
    upsertConfig: upsertAgentConfig,
  };
  const providersRepo = {
    getProvider: vi.fn(async () => (input.provider === undefined ? providerRow() : input.provider)),
    getModel: vi.fn(async () => (input.chatModel === undefined ? providerModelRow() : input.chatModel)),
    listModels: vi.fn(async () => {
      const model = input.chatModel === undefined ? providerModelRow() : input.chatModel;

      return model === null ? [] : [model];
    }),
  };
  const projectAiChatSettingsRepo = {
    getSettings: vi.fn(async (query: { chatKey: string }) => {
      if (query.chatKey === 'copilot-dispatcher') {
        return (input.dispatcherSettingsRow ?? null) as never;
      }

      if (query.chatKey === 'copilot-executor') {
        return (input.executorSettingsRow ?? null) as never;
      }

      return null;
    }),
  };
  const memoryRepo = {
    listProjectMemory: vi.fn(async () => []),
  };
  const storyProfileFieldsRepo = {
    listFields: vi.fn(async () => []),
  };
  const copilotProposalsRepo = {
    create: vi.fn(
      async (createInput: {
        projectId: string;
        threadSessionId: string;
        messageId?: string | null;
        kind: string;
        payload: unknown;
        provenance?: unknown;
      }) => {
        const created = proposalRow({
          id: `proposal-${proposals.size + 1}`,
          project_id: createInput.projectId,
          thread_session_id: createInput.threadSessionId,
          message_id: createInput.messageId ?? null,
          kind: createInput.kind,
          payload_json: createInput.payload as CopilotProposalRow['payload_json'],
          provenance_json: (createInput.provenance ?? {}) as CopilotProposalRow['provenance_json'],
        });
        proposals.set(created.id, created);

        return created;
      },
    ),
    getById: vi.fn(async (id: string) => proposals.get(id) ?? null),
    listByProject: vi.fn(
      async (query: { projectId: string; threadSessionId?: string; status?: string }) =>
        [...proposals.values()].filter(
          (row) =>
            row.project_id === query.projectId &&
            (query.threadSessionId === undefined || row.thread_session_id === query.threadSessionId) &&
            (query.status === undefined || row.status === query.status),
        ),
    ),
    listByThread: vi.fn(async (threadSessionId: string) =>
      [...proposals.values()].filter((row) => row.thread_session_id === threadSessionId),
    ),
    countPendingByThread: vi.fn(async (threadSessionIds: readonly string[]) => {
      const counts = new Map<string, number>();

      for (const id of threadSessionIds) {
        counts.set(
          id,
          [...proposals.values()].filter((row) => row.thread_session_id === id && row.status === 'pending')
            .length,
        );
      }

      return counts;
    }),
    updateStatus: vi.fn(
      async (updateInput: {
        id: string;
        status: CopilotProposalRow['status'];
        appliedAt?: string | null;
        error?: string | null;
        provenance?: unknown;
      }) => {
        const existing = proposals.get(updateInput.id);

        if (!existing) {
          throw new Error(`Unknown proposal in mock: ${updateInput.id}`);
        }

        const updated: CopilotProposalRow = {
          ...existing,
          status: updateInput.status,
          ...(updateInput.appliedAt === undefined ? {} : { applied_at: updateInput.appliedAt }),
          ...(updateInput.error === undefined ? {} : { error: updateInput.error }),
          ...(updateInput.provenance === undefined
            ? {}
            : { provenance_json: updateInput.provenance as CopilotProposalRow['provenance_json'] }),
        };
        proposals.set(updated.id, updated);

        return updated;
      },
    ),
    deleteByMessage: vi.fn(
      async (deleteInput: { messageId: string; keepAccepted?: boolean }) => {
        let deleted = 0;

        for (const [id, row] of [...proposals.entries()]) {
          if (row.message_id !== deleteInput.messageId) {
            continue;
          }

          if (deleteInput.keepAccepted === true && row.status === 'accepted') {
            continue;
          }

          proposals.delete(id);
          deleted += 1;
        }

        return deleted;
      },
    ),
  };
  const messageTracesRepo = {
    upsertTrace: vi.fn(async () => undefined),
    get: vi.fn(async () => null),
  };

  return {
    projectsRepo,
    sessionsRepo,
    storyCodexRepo,
    copilotProposalsRepo,
    messagesRepo: messagesMock.repo,
    providersRepo,
    projectAiChatSettingsRepo,
    storyCharacterAgentsRepo,
    storyAttributeLibraryRepo,
    storyAttributeLibraryGroupsRepo,
    upsertAgentConfig,
    sessions,
    proposals,
    entities,
    allProjects,
    messages: messagesMock.messages,
    repositories: {
      projects: projectsRepo,
      sessions: sessionsRepo,
      storyCodex: storyCodexRepo,
      copilotProposals: copilotProposalsRepo,
      messages: messagesMock.repo,
      providers: providersRepo,
      projectAiChatSettings: projectAiChatSettingsRepo,
      storyCharacterAgents: storyCharacterAgentsRepo,
      storyAttributeLibrary: storyAttributeLibraryRepo,
      storyAttributeLibraryGroups: storyAttributeLibraryGroupsRepo,
      memory: memoryRepo,
      storyProfileFields: storyProfileFieldsRepo,
      messageTraces: messageTracesRepo,
    } as unknown as Repositories,
  };
}

function createStoryCodexServiceMock(entities: StoryEntityRow[]) {
  const updateEntity = vi.fn(
    async (input: {
      projectId: string;
      id: string;
      summary?: string;
      attributes?: unknown;
      attributeVisibility?: unknown;
    }) => {
      const index = entities.findIndex((entity) => entity.id === input.id);

      if (index === -1) {
        throw new RangeError(`Unknown entity in mock: ${input.id}`);
      }

      const existing = entities[index]!;
      const updated: StoryEntityRow = {
        ...existing,
        ...(input.summary === undefined ? {} : { summary: input.summary }),
        ...(input.attributes === undefined
          ? {}
          : { attributes_json: input.attributes as StoryEntityRow['attributes_json'] }),
        ...(input.attributeVisibility === undefined
          ? {}
          : {
              attribute_visibility_json:
                input.attributeVisibility as StoryEntityRow['attribute_visibility_json'],
            }),
      };
      entities[index] = updated;

      return {
        id: updated.id,
        projectId: updated.project_id,
        kindId: updated.kind_id,
        refSlug: updated.ref_slug,
        label: updated.label,
        summary: updated.summary,
        status: updated.status,
        attributes: updated.attributes_json,
        attributeVisibility: updated.attribute_visibility_json,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },
  );
  const createEntity = vi.fn(
    async (input: {
      projectId: string;
      kindId: StoryEntityRow['kind_id'];
      label: string;
      summary?: string;
      attributes?: unknown;
    }) => {
      const created: StoryEntityRow = storyEntityRow({
        id: `entity-${entities.length + 1}`,
        project_id: input.projectId,
        kind_id: input.kindId,
        label: input.label,
        ref_slug: `CH_NEW_${entities.length + 1}`,
        summary: input.summary ?? '',
        attributes_json: (input.attributes ?? {}) as StoryEntityRow['attributes_json'],
      });
      entities.push(created);

      return {
        id: created.id,
        projectId: created.project_id,
        kindId: created.kind_id,
        refSlug: created.ref_slug,
        label: created.label,
        summary: created.summary,
        status: created.status,
        attributes: created.attributes_json,
        attributeVisibility: created.attribute_visibility_json,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },
  );
  const createRelation = vi.fn(
    async (input: {
      projectId: string;
      sourceEntityId: string;
      targetEntityId: string;
      relationType: string;
    }) => ({
      id: `relation-${input.sourceEntityId}-${input.targetEntityId}`,
      projectId: input.projectId,
      sourceEntityId: input.sourceEntityId,
      targetEntityId: input.targetEntityId,
      relationType: input.relationType,
      status: 'active' as const,
      reachJson: { all: true, holders: [] },
      attributes: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  );
  // Ф7a: аппликатор belief.author вызывает ЭТОТ метод (тот же путь, что канал
  // storyCodex:authorCharacterBelief) — минимально валидный мок, достаточный для проверки того,
  // что copilot-service передал правильные payload-поля дальше.
  const authorCharacterBelief = vi.fn(
    async (input: {
      projectId: string;
      holderEntityId: string;
      targetEntityId: string;
      aboutAttribute: string | null;
      summary: string;
      confidence?: number;
    }) => ({
      id: `belief-${input.holderEntityId}-${input.targetEntityId}`,
      projectId: input.projectId,
      holderEntityId: input.holderEntityId,
      targetEntityId: input.targetEntityId,
      kind: 'belief' as const,
      stateKey: input.aboutAttribute === null ? 'authored-belief' : `reveal:${input.aboutAttribute}`,
      value: { summary: input.summary, confidence: input.confidence ?? 0.6 },
      source: 'manual' as const,
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  );

  // Ф7c: аппликатор profile-field.create вызывает ЭТОТ метод (тот же путь, что канал
  // storyCodex:createProfileField) — минимально валидный мок, id стабильно предсказуем ключом поля.
  const createProfileField = vi.fn(
    async (input: { projectId: string; kindId: string; key: string; label: string }) => ({
      id: `field-${input.key}`,
      projectId: input.projectId,
      kindId: input.kindId,
      key: input.key,
      label: input.label,
      description: '',
      fieldType: 'tag_list' as const,
      valueFormat: 'compact_tags' as const,
      storagePath: `attributes.${input.key}`,
      isSystem: false,
      isEnabled: true,
      isRequired: false,
      includeInContext: true,
      genderScope: 'all' as const,
      defaultVisibility: 'private' as const,
      sortOrder: 10,
      promptHint: '',
      settings: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  );

  return {
    updateEntity,
    createEntity,
    createRelation,
    authorCharacterBelief,
    createProfileField,
  } as unknown as StoryCodexService;
}

// Ф7c: мок библиотеки атрибутов — аппликатор attribute-template.create вызывает ТОЛЬКО createTemplate.
function createStoryAttributeLibraryServiceMock() {
  const createTemplate = vi.fn(async (input: { key: string; label: string; kindId?: string }) => ({
    id: `template-${input.key}`,
    kindId: input.kindId ?? 'character',
    key: input.key,
    label: input.label,
    description: '',
    fieldType: 'tag_list' as const,
    valueFormat: 'compact_tags' as const,
    genderScope: 'all' as const,
    defaultVisibility: 'private' as const,
    includeInContext: true,
    isRequired: false,
    isNsfw: false,
    promptHint: '',
    settings: {},
    sortOrder: 10,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));

  return { createTemplate } as unknown as StoryAttributeLibraryService;
}

// Ф7a: мок projects-сервиса — аппликатор draft.patch зовёт ТОЛЬКО updateStoryDraft.
function createProjectsServiceMock(overrides: { readonly title?: string } = {}) {
  const updateStoryDraft = vi.fn(
    async (input: { projectId: string; draftMarkdown: string }) => ({
      id: input.projectId,
      type: 'interactive-story' as const,
      title: overrides.title ?? 'Тихий город',
      language: 'ru',
      nsfw: false,
      tags: [],
      status: 'active' as const,
      providerId: 'provider-1',
      chatModelId: 'chat-model-1',
      embeddingModelId: null,
      rerankerModelId: null,
      storySetup: {
        setupPhase: 'drafting' as const,
        templateId: 'slice-of-life' as const,
        draftMarkdown: input.draftMarkdown,
      },
      createdAt: timestamp,
      updatedAt: timestamp,
      lastOpenedAt: null,
    }),
  );
  // Ф7b: аппликатор parameters.patch зовёт ТОЛЬКО этот метод (тот же канал, что
  // projects:updateStoryParameters) — параметры уже смержены на аппликаторе ДО вызова, мок просто
  // эхом возвращает то, что пришло, как реальный канал сохранил бы.
  const updateStoryParameters = vi.fn(
    async (input: { projectId: string; parameters: unknown }) => ({
      id: input.projectId,
      type: 'interactive-story' as const,
      title: overrides.title ?? 'Тихий город',
      language: 'ru',
      nsfw: false,
      tags: [],
      status: 'active' as const,
      providerId: 'provider-1',
      chatModelId: 'chat-model-1',
      embeddingModelId: null,
      rerankerModelId: null,
      storySetup: {
        setupPhase: 'drafting' as const,
        templateId: 'slice-of-life' as const,
        draftMarkdown: '',
        parameters: input.parameters,
      },
      createdAt: timestamp,
      updatedAt: timestamp,
      lastOpenedAt: null,
    }),
  );

  return { updateStoryDraft, updateStoryParameters } as unknown as ProjectsService;
}

// Ф7c: updatePreparation опционально пишет в ТОТ ЖЕ sessions Map, что читает repositories.sessions
// (applyScenePatchProposal читает текущую подготовку через repositories.sessions.getSession) — так
// повторный apply (идемпотентность) видит актуальное записанное состояние, как в реальном сервисе.
function createStoryScenesServiceMock(sessions?: Map<string, SessionRow>) {
  const create = vi.fn(async (input: { projectId: string; title: string; preparation?: unknown }) => ({
    id: 'scene-session-1',
    projectId: input.projectId,
    title: input.title,
    status: 'active',
    settings: { sessionKind: 'scene', phase: 'draft', preparationRequired: true, sceneSetup: input.preparation },
    storyTimeOrdinal: null,
    storyTimeLabel: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
  }));
  const updatePreparation = vi.fn(async (input: { sessionId: string; preparation: unknown }) => {
    const existing = sessions?.get(input.sessionId);

    if (existing !== undefined && sessions !== undefined) {
      const existingSettings = (existing.settings_json ?? {}) as { story?: Record<string, unknown> };
      sessions.set(input.sessionId, {
        ...existing,
        settings_json: {
          story: {
            ...existingSettings.story,
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: input.preparation,
          },
        },
      } as SessionRow);
    }

    return {
      id: input.sessionId,
      projectId: 'story-project-1',
      title: existing?.title ?? 'Сцена',
      status: 'active',
      settings: { sessionKind: 'scene', phase: 'draft', preparationRequired: true, sceneSetup: input.preparation },
      storyTimeOrdinal: null,
      storyTimeLabel: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      lastMessageAt: null,
    };
  });

  return { create, updatePreparation } as unknown as StoryScenesService;
}

function createCopilotServiceForTest(input: {
  readonly repositories: Repositories;
  readonly storyCodex?: StoryCodexService;
  readonly adapter?: ProviderAdapter;
  readonly storyScenes?: StoryScenesService;
  readonly storyLibrary?: StoryAttributeLibraryService;
  readonly projects?: ProjectsService;
  // 'development' по умолчанию — большинство sendTurn-тестов проверяет, что трасса реально
  // записывается (upsertTrace вызван, узлы содержат copilotDispatcher); 'production' (recorder
  // выключен) нигде отдельно не тестируется — эта ветка общая для всех message-trace рекордеров
  // проекта (chat/story), не специфична для соавтора.
  readonly traceMode?: 'production' | 'development';
}) {
  const { adapter } = adapterReturning();

  return createCopilotService({
    repositories: input.repositories,
    storyCodex: input.storyCodex ?? createStoryCodexServiceMock([]),
    adapterRegistry: adapterRegistryFor(input.adapter ?? adapter),
    storyScenes: input.storyScenes ?? createStoryScenesServiceMock(),
    storyLibrary: input.storyLibrary ?? createStoryAttributeLibraryServiceMock(),
    projects: input.projects ?? createProjectsServiceMock(),
    traceMode: input.traceMode ?? 'development',
  });
}

describe('copilot service', () => {
  describe('createThread / listThreads', () => {
    it('creates a thread session with copilot-thread settings', async () => {
      const { repositories, sessionsRepo } = createRepositoriesMock({ sessions: new Map() });
      const service = createCopilotServiceForTest({ repositories });

      const thread = await service.createThread({
        projectId: 'story-project-1',
        title: 'Разобрать сюжетную дыру',
        scope: { type: 'entity', id: 'character-anna' },
      });

      expect(thread).toMatchObject({
        title: 'Разобрать сюжетную дыру',
        status: 'active',
        // Легаси-вход { type, id } нормализуется в каноническую форму { surface, entityId } (back-compat).
        scope: { surface: 'entity', entityId: 'character-anna' },
        closedSummary: null,
        pendingProposalCount: 0,
      });
      expect(sessionsRepo.createSession).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          title: 'Разобрать сюжетную дыру',
          settings: {
            kind: 'copilot-thread',
            scope: { surface: 'entity', entityId: 'character-anna' },
          },
        }),
      );
    });

    it('defaults the title when none is given', async () => {
      const { repositories } = createRepositoriesMock({ sessions: new Map() });
      const service = createCopilotServiceForTest({ repositories });

      const thread = await service.createThread({ projectId: 'story-project-1' });

      expect(thread.title.length).toBeGreaterThan(0);
    });

    it('lists only copilot-thread sessions, with pending proposal counts, ignoring other kinds', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ id: 'thread-1' })],
        [
          'scene-1',
          threadSessionRow({
            id: 'scene-1',
            title: 'Сцена',
            settings_json: { sessionKind: 'scene' },
          }),
        ],
      ]);
      const proposals = new Map<string, CopilotProposalRow>([
        ['p1', proposalRow({ id: 'p1', thread_session_id: 'thread-1', status: 'pending' })],
        ['p2', proposalRow({ id: 'p2', thread_session_id: 'thread-1', status: 'accepted' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals });
      const service = createCopilotServiceForTest({ repositories });

      const threads = await service.listThreads({ projectId: 'story-project-1' });

      expect(threads).toHaveLength(1);
      expect(threads[0]).toMatchObject({ id: 'thread-1', pendingProposalCount: 1 });
    });

    it('normalizes a legacy { type, id } scope on an old thread row so listThreads does not crash on strict DTO (regression)', async () => {
      const sessions = new Map<string, SessionRow>([
        [
          'thread-legacy',
          threadSessionRow({
            id: 'thread-legacy',
            settings_json: { kind: 'copilot-thread', scope: { type: 'entity', id: 'character-anna' } },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions });
      const service = createCopilotServiceForTest({ repositories });

      const threads = await service.listThreads({ projectId: 'story-project-1' });

      expect(threads).toHaveLength(1);
      // Легаси-scope нормализован в каноническую форму { surface, entityId } → проходит strict
      // copilotThreadDtoSchema (сырой { type, id } ронял валидацию выхода IPC для всего проекта).
      expect(threads[0]?.scope).toEqual({ surface: 'entity', entityId: 'character-anna' });
    });

    it('rejects a request for a missing or non-story project', async () => {
      const { repositories } = createRepositoriesMock({ project: null });
      const service = createCopilotServiceForTest({ repositories });

      await expect(service.listThreads({ projectId: 'story-project-1' })).rejects.toThrow(
        'Проект недоступен.',
      );
    });
  });

  describe('closeThread', () => {
    it('builds a deterministic summary from applied proposals and archives the session (no LLM summary attempted without messages)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'p1',
          proposalRow({
            id: 'p1',
            kind: 'entity.patch',
            payload_json: { entityId: 'character-anna' },
            status: 'accepted',
          }),
        ],
        [
          'p2',
          proposalRow({
            id: 'p2',
            kind: 'entity.create',
            payload_json: { kindId: 'character', name: 'Марк', attributes: {} },
            status: 'accepted',
          }),
        ],
        ['p3', proposalRow({ id: 'p3', status: 'pending' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const service = createCopilotServiceForTest({ repositories });

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(closed.status).toBe('archived');
      expect(closed.closedSummary).toBe(
        'Применено 2 предложения: правка сущности character-anna; создание «Марк».',
      );
    });

    it('reports no changes when nothing was applied', async () => {
      const { repositories } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(closed.closedSummary).toBe('Тред закрыт без применённых изменений.');
    });

    it('rejects closing a thread that belongs to another project', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ project_id: 'other-project' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.closeThread({ projectId: 'story-project-1', threadSessionId: 'thread-1' }),
      ).rejects.toThrow('Тред соавтора недоступен');
    });

    it('prefixes the deterministic summary with an LLM summary when the thread has messages and the LLM returns a valid summary', async () => {
      const { repositories } = createRepositoriesMock();
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'user',
        content: 'Помоги придумать антагониста для города.',
      });
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'assistant',
        content: 'Предлагаю сделать антагонистом главу городской стражи.',
      });
      const llmSummary = 'Обсудили антагониста для города и предложили главу стражи в этой роли навсегда.';
      const { adapter, completeChat } = adapterReturning(llmSummary);
      const service = createCopilotServiceForTest({ repositories, adapter });

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(completeChat).toHaveBeenCalledTimes(1);
      expect(closed.closedSummary?.startsWith(llmSummary)).toBe(true);
      expect(closed.closedSummary).toContain('Тред закрыт без применённых изменений.');
    });

    it('falls back to the deterministic summary alone when the LLM throws', async () => {
      const { repositories } = createRepositoriesMock();
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'user',
        content: 'Помоги придумать антагониста.',
      });
      const completeChat = vi.fn(async () => {
        throw new Error('provider unreachable');
      });
      const adapter = { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
      const service = createCopilotServiceForTest({ repositories, adapter });

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(closed.closedSummary).toBe('Тред закрыт без применённых изменений.');
    });

    it('falls back to the deterministic summary alone when the LLM returns junk shorter than 20 chars', async () => {
      const { repositories } = createRepositoriesMock();
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'user',
        content: 'Помоги придумать антагониста.',
      });
      const { adapter } = adapterReturning('ок');
      const service = createCopilotServiceForTest({ repositories, adapter });

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(closed.closedSummary).toBe('Тред закрыт без применённых изменений.');
    });

    it('never calls the LLM when the thread has no messages', async () => {
      const { repositories } = createRepositoriesMock();
      const { adapter, completeChat } = adapterReturning('не должно быть вызвано никогда');
      const service = createCopilotServiceForTest({ repositories, adapter });

      await service.closeThread({ projectId: 'story-project-1', threadSessionId: 'thread-1' });

      expect(completeChat).not.toHaveBeenCalled();
    });
  });

  describe('createProposal', () => {
    it('validates payload against its declared kind and persists it', async () => {
      const { repositories } = createRepositoriesMock({ proposals: new Map() });
      const service = createCopilotServiceForTest({ repositories });

      const proposal = await service.createProposal({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
        kind: 'entity.patch',
        payload: { entityId: 'character-anna', summary: 'Новый текст.' },
        provenance: { source: 'thread' },
      });

      expect(proposal).toMatchObject({
        kind: 'entity.patch',
        status: 'pending',
        payload: { entityId: 'character-anna', summary: 'Новый текст.' },
        provenance: { source: 'thread' },
      });
    });

    it('rejects a payload that does not match its declared kind', async () => {
      const { repositories } = createRepositoriesMock({ proposals: new Map() });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.createProposal({
          projectId: 'story-project-1',
          threadSessionId: 'thread-1',
          kind: 'entity.patch',
          // entity.create shape under entity.patch kind.
          payload: { kindId: 'character', name: 'Марк', attributes: {} },
        }),
      ).rejects.toThrow();
    });

    it('rejects a thread belonging to another project', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ project_id: 'other-project' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals: new Map() });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.createProposal({
          projectId: 'story-project-1',
          threadSessionId: 'thread-1',
          kind: 'entity.patch',
          payload: { entityId: 'character-anna' },
        }),
      ).rejects.toThrow('Тред соавтора недоступен');
    });

    it('rejects a non-copilot-thread session', async () => {
      const sessions = new Map<string, SessionRow>([
        [
          'thread-1',
          threadSessionRow({ settings_json: { sessionKind: 'scene' } }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals: new Map() });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.createProposal({
          projectId: 'story-project-1',
          threadSessionId: 'thread-1',
          kind: 'entity.patch',
          payload: { entityId: 'character-anna' },
        }),
      ).rejects.toThrow('не является тредом соавтора');
    });
  });

  describe('applyProposal — entity.patch', () => {
    it('merges patched attributes into the existing set without dropping other keys', async () => {
      const entities = [
        storyEntityRow({ attributes_json: { role: 'соседка', voice: 'quiet' } }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: { entityId: 'character-anna', attributes: { voice: 'warm' } },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(result.result).toEqual({ entityId: 'character-anna' });
      expect(result.proposal.status).toBe('accepted');
      expect(result.proposal.appliedAt).not.toBeNull();
      expect(storyCodex.updateEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          id: 'character-anna',
          attributes: { role: 'соседка', voice: 'warm' },
        }),
      );
    });

    it('merges attribute visibility overrides the same way', async () => {
      const entities = [
        storyEntityRow({
          attributes_json: { role: 'соседка' },
          attribute_visibility_json: { role: 'public' },
        }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: {
              entityId: 'character-anna',
              attributeVisibility: { voice: 'private' },
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });

      expect(storyCodex.updateEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          attributeVisibility: { role: 'public', voice: 'private' },
        }),
      );
    });

    it('fails loud when the target entity does not exist, leaving the proposal pending with an error', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: { entityId: 'missing-entity' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities: [], proposals });
      const service = createCopilotServiceForTest({ repositories, storyCodex: createStoryCodexServiceMock([]) });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Сущность недоступна');

      const stored = await repositories.copilotProposals.getById('proposal-1');

      expect(stored).toMatchObject({ status: 'pending', error: expect.stringContaining('Сущность недоступна') });
    });

    it('applies both attributes and the agent section from a single patch, writing goals to the character agent config', async () => {
      const entities = [storyEntityRow({ attributes_json: { role: 'соседка' } })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: {
              entityId: 'character-anna',
              attributes: { role: 'подруга' },
              agent: { goals: ['узнать правду', 'защитить город'], voice: 'terse' },
            },
          }),
        ],
      ]);
      const { repositories, upsertAgentConfig } = createRepositoriesMock({
        entities,
        proposals,
        agents: [
          {
            id: 'agent-1',
            entity_id: 'character-anna',
            enabled: true,
            display_name: 'Анна',
            goals_json: ['старая цель'],
            boundaries_json: [],
            initiative: 'low',
            voice: 'natural',
          },
        ],
      });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(result.proposal.status).toBe('accepted');
      expect(storyCodex.updateEntity).toHaveBeenCalledWith(
        expect.objectContaining({ attributes: { role: 'подруга' } }),
      );
      // enabled/initiative/displayName/boundaries НЕ были заданы в патче — должны прийти из
      // текущего конфига (enabled: true, initiative: low), а не из дефолтов схемы.
      expect(upsertAgentConfig).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        entityId: 'character-anna',
        config: {
          enabled: true,
          displayName: 'Анна',
          initiative: 'low',
          voice: 'terse',
          goals: ['узнать правду', 'защитить город'],
          boundaries: [],
        },
      });
    });

    it('applies an agent-only patch (no card fields) without calling updateEntity — regression for empty-update apply failure', async () => {
      // #7 entity.fill-agent-from-draft / #8 entity.fill-agent шлют патч БЕЗ карточных полей —
      // только { entityId, agent }. Раньше applyEntityPatchProposal всё равно звал storyCodex
      // .updateEntity с пустым патчем → refine «At least one story entity field must be updated»
      // ронял apply, агент не применялся («Не удалось применить предложение»).
      const entities = [storyEntityRow({ attributes_json: { role: 'соседка' } })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: {
              entityId: 'character-anna',
              agent: { goals: ['узнать правду'], boundaries: ['не лгать'], initiative: 'med', voice: 'natural' },
            },
          }),
        ],
      ]);
      const { repositories, upsertAgentConfig } = createRepositoriesMock({ entities, proposals, agents: [] });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(result.proposal.status).toBe('accepted');
      expect(result.result).toEqual({ entityId: 'character-anna' });
      // Карточных полей нет → updateEntity НЕ вызывается; агент-секция всё равно применена.
      expect(storyCodex.updateEntity).not.toHaveBeenCalled();
      expect(upsertAgentConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          entityId: 'character-anna',
          config: expect.objectContaining({
            goals: ['узнать правду'],
            boundaries: ['не лгать'],
            initiative: 'med',
            voice: 'natural',
          }),
        }),
      );
    });

    it('rejects an agent section applied to a non-character entity, writing nothing', async () => {
      const entities = [
        storyEntityRow({ id: 'location-square', kind_id: 'location', attributes_json: {} }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: { entityId: 'location-square', agent: { goals: ['цель'] } },
          }),
        ],
      ]);
      const { repositories, upsertAgentConfig } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Агент-настройки применимы только к персонажам.');

      // Fail-loud ДО любых записей: ни карточка, ни агент-конфиг не тронуты.
      expect(storyCodex.updateEntity).not.toHaveBeenCalled();
      expect(upsertAgentConfig).not.toHaveBeenCalled();
    });
  });

  describe('applyProposal — entity.create', () => {
    it('creates the entity and its relations', async () => {
      const target = storyEntityRow({ id: 'character-victor', label: 'Виктор' });
      const entities = [target];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.create',
            payload_json: {
              kindId: 'character',
              name: 'Марк',
              attributes: { role: 'сосед' },
              relations: [{ targetEntityId: 'character-victor', relationType: 'neighbor' }],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(storyCodex.createEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          kindId: 'character',
          label: 'Марк',
          attributes: { role: 'сосед', name: 'Марк' },
        }),
      );
      expect(storyCodex.createRelation).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          targetEntityId: 'character-victor',
          relationType: 'neighbor',
        }),
      );
      // Мок createEntity нумерует новые сущности `entity-N`; здесь ровно одна затравочная (target)
      // сущность в наборе, поэтому первая созданная — entity-2.
      expect(result.result.entityId).toBe('entity-2');
      expect(result.proposal.status).toBe('accepted');
    });

    // Политика «всё извлечённое приватно» (copilot-operations/extracted-attributes.ts): карту
    // видимости кладёт операция в payload, apply обязан пробросить её в createEntity как есть.
    it('forwards payload attributeVisibility into createEntity', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.create',
            payload_json: {
              kindId: 'character',
              name: 'Ивга',
              attributes: { role: 'травница', goals: 'вернуть лавку' },
              attributeVisibility: { role: 'private', goals: 'private' },
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities: [], proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });

      expect(storyCodex.createEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          attributes: { role: 'травница', goals: 'вернуть лавку', name: 'Ивга' },
          attributeVisibility: { role: 'private', goals: 'private' },
        }),
      );
    });

    it('fails loud before any writes when a relation target does not exist', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.create',
            payload_json: {
              kindId: 'character',
              name: 'Марк',
              attributes: {},
              relations: [{ targetEntityId: 'ghost-entity', relationType: 'neighbor' }],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities: [], proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Целевая сущность связи недоступна');

      expect(storyCodex.createEntity).not.toHaveBeenCalled();
      expect(storyCodex.createRelation).not.toHaveBeenCalled();

      const stored = await repositories.copilotProposals.getById('proposal-1');

      expect(stored?.status).toBe('pending');
    });
  });

  describe('applyProposal — scene.propose', () => {
    it('creates a scene session from a valid draft, returns its id, and is idempotent on re-apply', async () => {
      const entities = [
        storyEntityRow({ id: 'character-anna' }),
        storyEntityRow({ id: 'character-victor', kind_id: 'character', label: 'Виктор' }),
        storyEntityRow({ id: 'location-square', kind_id: 'location', label: 'Площадь' }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.propose',
            payload_json: {
              title: 'Встреча на площади',
              locationEntityId: 'location-square',
              participantEntityIds: ['character-anna', 'character-victor'],
              openingSituation: 'Анна и Виктор случайно сталкиваются на площади вечером.',
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyScenes = createStoryScenesServiceMock();
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(storyScenes.create).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          title: 'Встреча на площади',
          preparation: expect.objectContaining({
            locationEntityId: 'location-square',
            participants: ['character-anna', 'character-victor'],
            openingSituation: 'Анна и Виктор случайно сталкиваются на площади вечером.',
            confirmed: false,
          }),
        }),
      );
      expect(result.result.entityId).toBe('scene-session-1');
      expect(result.proposal.status).toBe('accepted');

      // Повторный apply уже принятого предложения — идемпотентный no-op, без второго вызова create.
      const second = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(second.result.entityId).toBe('scene-session-1');
      expect(storyScenes.create).toHaveBeenCalledTimes(1);
    });

    it('fails loud when a participant does not exist, creating no scene', async () => {
      const entities = [storyEntityRow({ id: 'character-anna' })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.propose',
            payload_json: {
              title: 'Встреча',
              participantEntityIds: ['character-anna', 'ghost-character'],
              openingSituation: 'Ситуация.',
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyScenes = createStoryScenesServiceMock();
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Участник сцены недоступен');

      expect(storyScenes.create).not.toHaveBeenCalled();
    });
  });

  describe('applyProposal — draft.patch (Ф7a)', () => {
    it('saves the revised markdown through projects.updateStoryDraft and returns the project id', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'draft.patch',
            payload_json: {
              revisedMarkdown: '# Тихий город\n\nАнна слышит шаги на лестнице.',
              summary: 'Добавил открывающую сцену.',
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const projects = createProjectsServiceMock();
      const service = createCopilotServiceForTest({ repositories, projects });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(projects.updateStoryDraft).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        draftMarkdown: '# Тихий город\n\nАнна слышит шаги на лестнице.',
      });
      expect(result.result.entityId).toBe('story-project-1');
      expect(result.proposal.status).toBe('accepted');
    });
  });

  describe('applyProposal — belief.author (Ф7a)', () => {
    it('authors the belief through storyCodex.authorCharacterBelief and returns the holder id', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'belief.author',
            payload_json: {
              holderEntityId: 'character-anna',
              targetEntityId: 'character-victor',
              aboutAttribute: 'role',
              belief: 'Анна думает, что Виктор — торговец контрабандой.',
              confidence: 0.8,
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(storyCodex.authorCharacterBelief).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        holderEntityId: 'character-anna',
        targetEntityId: 'character-victor',
        aboutAttribute: 'role',
        summary: 'Анна думает, что Виктор — торговец контрабандой.',
        confidence: 0.8,
      });
      expect(result.result.entityId).toBe('character-anna');
      expect(result.proposal.status).toBe('accepted');
    });

    it('is idempotent on re-apply (no second authorCharacterBelief call)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'belief.author',
            payload_json: {
              holderEntityId: 'character-anna',
              targetEntityId: 'character-victor',
              belief: 'Убеждение.',
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });
      const second = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(second.result.entityId).toBe('character-anna');
      expect(storyCodex.authorCharacterBelief).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyProposal — parameters.patch (Ф7b)', () => {
    it('merges the patch with the current project parameters (existing genre kept, patched field replaced)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'parameters.patch',
            payload_json: {
              patch: { pace: 'Быстрый', rating: 'mature' },
              summary: 'Настройка параметров: ускорить темп.',
            },
          }),
        ],
      ]);
      const project = projectRow({
        settings_json: {
          story: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: '',
            parameters: {
              genres: ['Драма'],
              toneTags: ['Тёплый'],
              pace: 'Размеренный',
              perspective: 'third-person-limited',
              detailLevel: 'balanced',
              agencyMode: 'hybrid',
              rating: 'teen',
              notes: '',
            },
          },
        },
      });
      const { repositories } = createRepositoriesMock({ proposals, project });
      const projects = createProjectsServiceMock();
      const service = createCopilotServiceForTest({ repositories, projects });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(projects.updateStoryParameters).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        // Существующий жанр «Драма» остался (патч его не трогал), pace/rating заменены патчем.
        parameters: expect.objectContaining({
          genres: ['Драма'],
          pace: 'Быстрый',
          rating: 'mature',
        }),
      });
      expect(result.result.entityId).toBe('story-project-1');
      expect(result.proposal.status).toBe('accepted');
    });

    it('is idempotent on re-apply (no second updateStoryParameters call)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'parameters.patch',
            payload_json: {
              patch: { pace: 'Быстрый' },
              summary: 'Настройка параметров: ускорить темп.',
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const projects = createProjectsServiceMock();
      const service = createCopilotServiceForTest({ repositories, projects });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });
      const second = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(second.result.entityId).toBe('story-project-1');
      expect(projects.updateStoryParameters).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyProposal — scene.patch (Ф7c)', () => {
    function sceneSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
      return {
        id: 'scene-1',
        project_id: 'story-project-1',
        title: 'Разговор в таверне',
        status: 'active',
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              location: 'Таверна «Полынь»',
              locationEntityId: null,
              participants: ['character-anna'],
              actors: [
                {
                  entityId: 'character-anna',
                  controller: 'ai-personal',
                  roleLabel: 'Хозяйка таверны',
                  instructions: '',
                  goals: ['старая цель'],
                  conditions: ['спокойна'],
                },
              ],
              openingSituation: 'Вечер, зал почти пуст.',
              possibleDevelopments: [],
              sceneDirection: { tempo: 'auto', toneTags: [], notes: '', maxReactors: 3 },
            },
          },
        },
        story_time_ordinal: null,
        story_time_label: null,
        created_at: timestamp,
        updated_at: timestamp,
        last_message_at: null,
        ...overrides,
      } as SessionRow;
    }

    it('merges a partial patch into the current scene preparation without dropping untouched fields', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow()],
        ['scene-1', sceneSessionRow()],
      ]);
      const entities = [storyEntityRow({ id: 'character-anna' })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.patch',
            payload_json: { sceneSessionId: 'scene-1', title: 'Тихий разговор' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, entities, proposals });
      const storyScenes = createStoryScenesServiceMock(sessions);
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(storyScenes.updatePreparation).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'scene-1',
          preparation: expect.objectContaining({
            // Нетронутые патчем поля целы: место, участники, опенинг, направление, актёр не пропали.
            location: 'Таверна «Полынь»',
            participants: ['character-anna'],
            openingSituation: 'Вечер, зал почти пуст.',
            actors: [
              expect.objectContaining({
                entityId: 'character-anna',
                roleLabel: 'Хозяйка таверны',
                goals: ['старая цель'],
              }),
            ],
          }),
        }),
      );
      expect(result.result.entityId).toBe('scene-1');
      expect(result.proposal.status).toBe('accepted');
    });

    it('updates an existing actor by entityId, replacing only the patched fields', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow()],
        ['scene-1', sceneSessionRow()],
      ]);
      const entities = [storyEntityRow({ id: 'character-anna' })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.patch',
            payload_json: {
              sceneSessionId: 'scene-1',
              actors: [{ entityId: 'character-anna', goals: ['новая цель'] }],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, entities, proposals });
      const storyScenes = createStoryScenesServiceMock(sessions);
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });

      expect(storyScenes.updatePreparation).toHaveBeenCalledWith(
        expect.objectContaining({
          preparation: expect.objectContaining({
            actors: [
              expect.objectContaining({
                entityId: 'character-anna',
                goals: ['новая цель'],
                // Незаданное патчем поле (roleLabel) осталось от текущего состояния актёра.
                roleLabel: 'Хозяйка таверны',
              }),
            ],
          }),
        }),
      );
    });

    it('adds a new actor by entityId when it is not among the current actors', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow()],
        ['scene-1', sceneSessionRow()],
      ]);
      const entities = [
        storyEntityRow({ id: 'character-anna' }),
        storyEntityRow({ id: 'character-victor', label: 'Виктор' }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.patch',
            payload_json: {
              sceneSessionId: 'scene-1',
              participantEntityIds: ['character-anna', 'character-victor'],
              actors: [{ entityId: 'character-victor', roleLabel: 'Случайный гость' }],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, entities, proposals });
      const storyScenes = createStoryScenesServiceMock(sessions);
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });

      expect(storyScenes.updatePreparation).toHaveBeenCalledWith(
        expect.objectContaining({
          preparation: expect.objectContaining({
            actors: expect.arrayContaining([
              expect.objectContaining({ entityId: 'character-anna' }),
              expect.objectContaining({ entityId: 'character-victor', roleLabel: 'Случайный гость' }),
            ]),
          }),
        }),
      );
    });

    it('fails loud before any writes when a participant does not exist, leaving the proposal pending', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow()],
        ['scene-1', sceneSessionRow()],
      ]);
      const entities = [storyEntityRow({ id: 'character-anna' })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.patch',
            payload_json: {
              sceneSessionId: 'scene-1',
              participantEntityIds: ['character-anna', 'ghost-character'],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, entities, proposals });
      const storyScenes = createStoryScenesServiceMock(sessions);
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Участник сцены недоступен');

      expect(storyScenes.updatePreparation).not.toHaveBeenCalled();

      const stored = await repositories.copilotProposals.getById('proposal-1');
      expect(stored).toMatchObject({ status: 'pending', error: expect.stringContaining('Участник сцены недоступен') });
    });

    it('fails loud when the target scene session does not belong to the project', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow()],
        ['scene-1', sceneSessionRow({ project_id: 'other-project' })],
      ]);
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.patch',
            payload_json: { sceneSessionId: 'scene-1', title: 'Тихий разговор' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals });
      const storyScenes = createStoryScenesServiceMock(sessions);
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Сцена недоступна');
    });

    it('is idempotent on re-apply (no second updatePreparation call)', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow()],
        ['scene-1', sceneSessionRow()],
      ]);
      const entities = [storyEntityRow({ id: 'character-anna' })];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'scene.patch',
            payload_json: { sceneSessionId: 'scene-1', title: 'Тихий разговор' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, entities, proposals });
      const storyScenes = createStoryScenesServiceMock(sessions);
      const service = createCopilotServiceForTest({ repositories, storyScenes });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });
      const second = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(second.result.entityId).toBe('scene-1');
      expect(storyScenes.updatePreparation).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyProposal — profile-field.create (Ф7c)', () => {
    it('creates the field through storyCodex.createProfileField and returns its id', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'profile-field.create',
            payload_json: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      // Payload несёт УЖЕ полный parse()d объект операции (дефолты схемы storyProfileFieldCreateSchema
      // заполнены на операции — см. copilot-operations/profile-field-create.ts), поэтому здесь
      // objectContaining, а не точный объект из 4 полей.
      expect(storyCodex.createProfileField).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          kindId: 'character',
          key: 'combat_style',
          label: 'Боевой стиль',
        }),
      );
      expect(result.result.entityId).toBe('field-combat_style');
      expect(result.proposal.status).toBe('accepted');
    });

    it('is idempotent on re-apply (no second createProfileField call)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'profile-field.create',
            payload_json: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });
      const second = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(second.result.entityId).toBe('field-combat_style');
      expect(storyCodex.createProfileField).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyProposal — attribute-template.create (направление «Принять заполняет форму»)', () => {
    // apply этого вида больше НЕ пишет шаблон в БД — левая форма экрана библиотеки берёт черновик
    // из payload'а предложения (staged через copilot-panel-controller) и запись происходит только
    // по «Создать шаблон». Здесь проверяем именно отсутствие побочного эффекта в БД.
    it('does not create a template in storyLibrary — only marks the proposal accepted', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'attribute-template.create',
            payload_json: { template: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' } },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyLibrary = createStoryAttributeLibraryServiceMock();
      const service = createCopilotServiceForTest({ repositories, storyLibrary });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(storyLibrary.createTemplate).not.toHaveBeenCalled();
      expect(result.result.entityId).toBeNull();
      expect(result.proposal.status).toBe('accepted');
    });

    it('is idempotent on re-apply (still no createTemplate call, same empty entityId)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'attribute-template.create',
            payload_json: { template: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' } },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyLibrary = createStoryAttributeLibraryServiceMock();
      const service = createCopilotServiceForTest({ repositories, storyLibrary });

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });
      const second = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(second.result.entityId).toBeNull();
      expect(storyLibrary.createTemplate).not.toHaveBeenCalled();
    });

    it('still fails apply when the payload is invalid (schema still validates)', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'attribute-template.create',
            // key отсутствует — обязательное поле схемы storyAttributeLibraryCreateSchema.
            payload_json: { template: { label: 'Боевой стиль' } },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyLibrary = createStoryAttributeLibraryServiceMock();
      const service = createCopilotServiceForTest({ repositories, storyLibrary });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow();
      expect(storyLibrary.createTemplate).not.toHaveBeenCalled();
    });
  });

  describe('applyProposal — idempotency and status guards', () => {
    it('is a no-op returning the current state when re-applying an accepted proposal', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            status: 'accepted',
            applied_at: timestamp,
            payload_json: { entityId: 'character-anna' },
            provenance_json: { appliedEntityId: 'character-anna' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([storyEntityRow()]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(result.result).toEqual({ entityId: 'character-anna' });
      expect(storyCodex.updateEntity).not.toHaveBeenCalled();
      expect(storyCodex.createEntity).not.toHaveBeenCalled();
    });

    it('rejects applying a rejected proposal', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'rejected' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([storyEntityRow()]);
      const service = createCopilotServiceForTest({ repositories, storyCodex });

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Предложение отклонено.');
    });
  });

  describe('rejectProposal', () => {
    it('transitions a pending proposal to rejected', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'pending' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const service = createCopilotServiceForTest({ repositories });

      const rejected = await service.rejectProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(rejected.status).toBe('rejected');
    });

    it('is idempotent when the proposal is already rejected', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'rejected' })],
      ]);
      const { repositories, copilotProposalsRepo } = createRepositoriesMock({ proposals });
      const service = createCopilotServiceForTest({ repositories });

      const rejected = await service.rejectProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(rejected.status).toBe('rejected');
      expect(copilotProposalsRepo.updateStatus).not.toHaveBeenCalled();
    });

    it('rejects trying to reject an already-accepted proposal', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'accepted' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.rejectProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('уже применено');
    });
  });

  describe('ensureLibraryScope', () => {
    it('creates the hidden system project container once, on the first call', async () => {
      const { repositories, projectsRepo } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });

      const result = await service.ensureLibraryScope();

      expect(projectsRepo.createProject).toHaveBeenCalledTimes(1);
      expect(projectsRepo.createProject).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'interactive-story',
          settings: { systemRole: 'copilot-library' },
        }),
      );
      expect(result).toEqual({ projectId: expect.any(String) });
    });

    it('is idempotent: a second call finds the already-created container instead of creating a duplicate', async () => {
      const { repositories, projectsRepo } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });

      const first = await service.ensureLibraryScope();
      const second = await service.ensureLibraryScope();

      expect(second).toEqual(first);
      expect(projectsRepo.createProject).toHaveBeenCalledTimes(1);
      // Второй вызов нашёл контейнер через listProjects (find-first по маркеру), а не создал новый.
      expect(projectsRepo.listProjects).toHaveBeenCalledTimes(2);
    });

    it('finds a pre-existing container by its systemRole marker instead of creating a new one', async () => {
      const existingContainer = projectRow({
        id: 'existing-library-container',
        title: 'Библиотека (служебный тред соавтора)',
        settings_json: { systemRole: 'copilot-library' },
      });
      const { repositories, projectsRepo } = createRepositoriesMock({
        allProjects: [existingContainer],
      });
      const service = createCopilotServiceForTest({ repositories });

      const result = await service.ensureLibraryScope();

      expect(result).toEqual({ projectId: 'existing-library-container' });
      expect(projectsRepo.createProject).not.toHaveBeenCalled();
    });
  });

  describe('sendTurn', () => {
    it('reply path: dispatcher returns {action:"reply"} — user+assistant complete, correct emit sequence, no proposals', async () => {
      const { repositories } = createRepositoriesMock();
      const { adapter } = adapterReturning(
        JSON.stringify({ action: 'reply', text: 'Могу подсказать, с чего начать сюжетную арку.' }),
      );
      const service = createCopilotServiceForTest({ repositories, adapter });
      const events: unknown[] = [];

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Что делать с сюжетом?' },
        (event) => events.push(event),
      );

      expect(result.assistantMessage.content).toBe('Могу подсказать, с чего начать сюжетную арку.');
      expect(result.proposalIds).toEqual([]);
      expect((events[0] as { type: string }).type).toBe('started');
      expect((events[1] as { type: string; step: string }).type).toBe('progress');
      expect((events[1] as { step: string }).step).toBe('recall');
      expect((events[2] as { step: string }).step).toBe('dispatcher');
      expect((events[events.length - 1] as { type: string }).type).toBe('completed');

      const storedUser = await repositories.messages.listRecentMessages('thread-1', 30);
      expect(storedUser.find((message) => message.role === 'user')?.status).toBe('complete');
      expect(storedUser.find((message) => message.role === 'assistant')?.status).toBe('complete');

      // Трасса записана (persistStoryTraceSafely → upsertTrace) и содержит узел copilotDispatcher —
      // recordCopilotTraceGraph сработал для reply-решения.
      expect(repositories.messageTraces.upsertTrace).toHaveBeenCalledTimes(1);
      const [traceCall] = (repositories.messageTraces.upsertTrace as ReturnType<typeof vi.fn>).mock.calls;
      const graph = (traceCall as [{ graph: { nodes: readonly { kind: string }[] } }])[0].graph;
      expect(graph.nodes.some((node) => node.kind === 'copilotDispatcher')).toBe(true);
    });

    it('operation path: dispatcher routes to entity.create — single card stage produces a proposal', async () => {
      const entities = [storyEntityRow({ id: 'character-victor', label: 'Виктор' })];
      const { repositories } = createRepositoriesMock({ entities });
      const { adapter } = adapterReturning(
        JSON.stringify({
          action: 'operation',
          operation: 'entity.create',
          kindId: 'character',
          instruction: 'Создай антагониста истории.',
        }),
        JSON.stringify({ name: 'Марк', summary: 'Антагонист.', attributes: { role: 'враг' } }),
      );
      const service = createCopilotServiceForTest({ repositories, adapter });
      const events: unknown[] = [];

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай антагониста.' },
        (event) => events.push(event),
      );

      expect(result.proposalIds).toHaveLength(1);
      expect(result.assistantMessage.metadata).toMatchObject({ proposalIds: result.proposalIds });

      const [proposal] = await service.listProposals({ projectId: 'story-project-1' });
      expect(proposal).toMatchObject({
        kind: 'entity.create',
        messageId: result.assistantMessage.id,
        provenance: { source: 'copilot-thread', operation: 'entity.create' },
      });
      expect(events.some((event) => (event as { step?: string }).step === 'operation')).toBe(true);
    });

    it('gates operations by thread surface: on the parameters screen an entity.create request degrades to a reply with no proposal', async () => {
      const sessions = new Map<string, SessionRow>([
        [
          'thread-1',
          threadSessionRow({ settings_json: { kind: 'copilot-thread', scope: { surface: 'parameters' } } }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions });
      const { adapter, completeChat } = adapterReturning(
        JSON.stringify({
          action: 'operation',
          operation: 'entity.create',
          kindId: 'character',
          instruction: 'Создай антагониста.',
        }),
      );
      const service = createCopilotServiceForTest({ repositories, adapter });

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай антагониста.' },
        () => {},
      );

      // entity.create вне набора surface=parameters (только parameters.patch) → деградация в reply
      // ДО запуска исполнителя: диспетчер вызван 1 раз, исполнитель — нет, предложений нет.
      expect(result.proposalIds).toEqual([]);
      expect(result.assistantMessage.content).toContain('Параметры истории');
      expect(result.assistantMessage.content).toContain('запустить нельзя');
      expect(completeChat).toHaveBeenCalledTimes(1);

      const [proposal] = await repositories.copilotProposals.listByProject({ projectId: 'story-project-1' });
      expect(proposal).toBeUndefined();
    });

    it('allows the surface-matched operation: on the world wiki an entity.create request runs and produces a proposal', async () => {
      const entities = [storyEntityRow({ id: 'character-victor', label: 'Виктор' })];
      const sessions = new Map<string, SessionRow>([
        [
          'thread-1',
          threadSessionRow({ settings_json: { kind: 'copilot-thread', scope: { surface: 'world-wiki' } } }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, sessions });
      const { adapter } = adapterReturning(
        JSON.stringify({
          action: 'operation',
          operation: 'entity.create',
          kindId: 'character',
          instruction: 'Создай антагониста.',
        }),
        JSON.stringify({ name: 'Марк', summary: 'Антагонист.', attributes: { role: 'враг' } }),
      );
      const service = createCopilotServiceForTest({ repositories, adapter });

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай антагониста.' },
        () => {},
      );

      // entity.create входит в набор surface=world-wiki → операция запускается штатно.
      expect(result.proposalIds).toHaveLength(1);
      const [proposal] = await service.listProposals({ projectId: 'story-project-1' });
      expect(proposal).toMatchObject({ kind: 'entity.create' });
    });

    it('degrades to a fallback reply (no throw) when the dispatcher returns junk on all 3 attempts', async () => {
      const { repositories } = createRepositoriesMock();
      const { adapter, completeChat } = adapterReturning('мусор', 'ещё мусор', 'опять мусор');
      const service = createCopilotServiceForTest({ repositories, adapter });

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Что делать?' },
        () => {},
      );

      expect(completeChat).toHaveBeenCalledTimes(3);
      expect(result.proposalIds).toEqual([]);
      expect(result.assistantMessage.content).toContain('Я не смог разобрать запрос.');

      const [proposal] = await repositories.copilotProposals.listByProject({ projectId: 'story-project-1' });
      expect(proposal).toBeUndefined();
    });

    it('reports a failed operation as an assistant message without creating a proposal, when the executor stage returns junk on all attempts', async () => {
      const { repositories } = createRepositoriesMock();
      const { adapter } = adapterReturning(
        JSON.stringify({
          action: 'operation',
          operation: 'entity.create',
          kindId: 'character',
          instruction: 'Создай персонажа.',
        }),
        'мусор',
        'ещё мусор',
        'опять мусор',
      );
      const service = createCopilotServiceForTest({ repositories, adapter });

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай персонажа.' },
        () => {},
      );

      expect(result.proposalIds).toEqual([]);
      expect(result.assistantMessage.content).toContain('Операция не выполнена');

      const [proposal] = await repositories.copilotProposals.listByProject({ projectId: 'story-project-1' });
      expect(proposal).toBeUndefined();
    });

    it('rejects sending a turn to an archived thread', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ status: 'archived' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.sendTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Привет' },
          () => {},
        ),
      ).rejects.toThrow('Тред закрыт.');
    });

    it('multi-proposal operation (Ф7a, draft.extract): all proposals land in the DB and metadata.proposalIds is complete', async () => {
      const project = projectRow({
        settings_json: {
          story: {
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
            draftMarkdown: 'Макс и Ольга встречаются на площади у фонтана.',
          },
        },
      });
      const { repositories } = createRepositoriesMock({ project });
      const { adapter } = adapterReturning(
        JSON.stringify({
          action: 'operation',
          operation: 'draft.extract',
          instruction: 'Извлеки новых персонажей из черновика.',
        }),
        JSON.stringify({
          entities: [
            { kindId: 'character', name: 'Макс', attributes: {} },
            { kindId: 'character', name: 'Ольга', attributes: {} },
          ],
        }),
        // Стадия связей пропускается — директория проекта пуста (createRepositoriesMock без entities
        // всё равно даёт 1 дефолтную сущность character-anna, поэтому очередь несёт и связи-ответ).
        JSON.stringify({ relations: [] }),
      );
      const service = createCopilotServiceForTest({ repositories, adapter });

      const result = await service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Извлеки персонажей.' },
        () => {},
      );

      expect(result.proposalIds).toHaveLength(2);
      expect(result.assistantMessage.metadata).toMatchObject({ proposalIds: result.proposalIds });

      const stored = await service.listProposals({ projectId: 'story-project-1' });
      expect(stored).toHaveLength(2);
      expect(stored.map((proposal) => proposal.id).sort()).toEqual([...result.proposalIds].sort());
      expect(stored.every((proposal) => proposal.kind === 'entity.create')).toBe(true);
      for (const proposal of stored) {
        expect(proposal.provenance).toMatchObject({ source: 'copilot-thread', operation: 'draft.extract' });
      }
    });

    describe('copilotTrustMode (Ф8)', () => {
      function trustModeProject(copilotTrustMode: boolean): ProjectRow {
        return projectRow({ settings_json: { story: { copilotTrustMode } } });
      }

      it('trust=true: the created proposal is auto-applied (accepted, appliedAt set), and the reply notes it', async () => {
        const entities = [storyEntityRow({ id: 'character-victor', label: 'Виктор' })];
        const { repositories } = createRepositoriesMock({ project: trustModeProject(true), entities });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'entity.create',
            kindId: 'character',
            instruction: 'Создай антагониста истории.',
          }),
          JSON.stringify({ name: 'Марк', summary: 'Антагонист.', attributes: { role: 'враг' } }),
          JSON.stringify({ relations: [] }),
        );
        const storyCodex = createStoryCodexServiceMock(entities);
        const service = createCopilotServiceForTest({ repositories, adapter, storyCodex });

        const result = await service.sendTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай антагониста.' },
          () => {},
        );

        expect(storyCodex.createEntity).toHaveBeenCalledTimes(1);
        expect(result.assistantMessage.content).toContain('Применено автоматически (доверенный режим).');

        const [proposal] = await service.listProposals({ projectId: 'story-project-1' });
        expect(proposal).toMatchObject({ status: 'accepted' });
        expect(proposal?.appliedAt).not.toBeNull();
        expect((proposal?.provenance as { appliedEntityId?: string } | null)?.appliedEntityId).toBeTruthy();
      });

      it('trust=true: attribute-template.create IS written to the DB (auto-mode has no review form, so it creates)', async () => {
        // Направление «Принять заполняет форму» делает РУЧНОЙ apply этого вида no-op'ом, но в
        // доверенном авто-режиме интерактивной формы нет — шаблон должен создаться сразу (autoApply
        // ветка). Плюс проверяем, что kindId форсится в character даже если модель вернула другой.
        const { repositories } = createRepositoriesMock({ project: trustModeProject(true) });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'attribute-template.create',
            instruction: 'Предложи шаблон «Боевой стиль».',
          }),
          JSON.stringify({ kindId: 'species', key: 'combat_style', label: 'Боевой стиль' }),
        );
        const storyLibrary = createStoryAttributeLibraryServiceMock();
        const service = createCopilotServiceForTest({ repositories, adapter, storyLibrary });

        const result = await service.sendTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Добавь шаблон в библиотеку.' },
          () => {},
        );

        expect(storyLibrary.createTemplate).toHaveBeenCalledTimes(1);
        expect(storyLibrary.createTemplate).toHaveBeenCalledWith(
          expect.objectContaining({ kindId: 'character', key: 'combat_style' }),
        );
        expect(result.assistantMessage.content).toContain('Применено автоматически (доверенный режим).');

        const [proposal] = await service.listProposals({ projectId: 'story-project-1' });
        expect(proposal).toMatchObject({ status: 'accepted' });
      });

      it('trust=true + applier throws: the proposal stays pending with an error, and the turn does not fail', async () => {
        const { repositories } = createRepositoriesMock({ project: trustModeProject(true) });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'entity.create',
            kindId: 'character',
            instruction: 'Создай антагониста истории.',
          }),
          JSON.stringify({ name: 'Марк', summary: 'Антагонист.', attributes: {} }),
          JSON.stringify({ relations: [] }),
        );
        const storyCodex = createStoryCodexServiceMock([]);
        // Аппликатор реально недоступен (напр. БД временно не отвечает) — тот же путь, что и любой
        // сбой applyPendingProposal, независимо от конкретной бизнес-валидации операции.
        vi.mocked(storyCodex.createEntity).mockRejectedValueOnce(new Error('storage unavailable'));
        const service = createCopilotServiceForTest({ repositories, adapter, storyCodex });

        const result = await service.sendTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай антагониста.' },
          () => {},
        );

        // Ход не упал — sendTurn вернул обычный результат, а не rejects.
        expect(result.proposalIds).toHaveLength(1);
        expect(storyCodex.createEntity).toHaveBeenCalledTimes(1);
        expect(result.assistantMessage.content).toContain(
          'Часть предложений не применилась — посмотрите карточки.',
        );

        const [proposal] = await service.listProposals({ projectId: 'story-project-1' });
        expect(proposal).toMatchObject({
          status: 'pending',
          error: expect.stringContaining('storage unavailable'),
        });
      });

      it('trust=false (default): the created proposal stays pending, unchanged from the pre-Ф8 behavior', async () => {
        const entities = [storyEntityRow({ id: 'character-victor', label: 'Виктор' })];
        const { repositories } = createRepositoriesMock({ project: trustModeProject(false), entities });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'entity.create',
            kindId: 'character',
            instruction: 'Создай антагониста истории.',
          }),
          JSON.stringify({ name: 'Марк', summary: 'Антагонист.', attributes: {} }),
          JSON.stringify({ relations: [] }),
        );
        const storyCodex = createStoryCodexServiceMock(entities);
        const service = createCopilotServiceForTest({ repositories, adapter, storyCodex });

        const result = await service.sendTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Создай антагониста.' },
          () => {},
        );

        expect(storyCodex.createEntity).not.toHaveBeenCalled();
        expect(result.assistantMessage.content).not.toContain('доверенный режим');

        const [proposal] = await service.listProposals({ projectId: 'story-project-1' });
        expect(proposal).toMatchObject({ status: 'pending', appliedAt: null });
      });

      it('trust=true + multi-proposal operation (draft.extract): every proposal, including extras, is auto-applied', async () => {
        const project = projectRow({
          settings_json: {
            story: {
              setupPhase: 'drafting',
              templateId: 'slice-of-life',
              draftMarkdown: 'Макс и Ольга встречаются на площади у фонтана.',
              copilotTrustMode: true,
            },
          },
        });
        const { repositories } = createRepositoriesMock({ project });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'draft.extract',
            instruction: 'Извлеки новых персонажей из черновика.',
          }),
          JSON.stringify({
            entities: [
              { kindId: 'character', name: 'Макс', attributes: {} },
              { kindId: 'character', name: 'Ольга', attributes: {} },
            ],
          }),
          JSON.stringify({ relations: [] }),
        );
        const service = createCopilotServiceForTest({ repositories, adapter });

        const result = await service.sendTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'Извлеки персонажей.' },
          () => {},
        );

        expect(result.proposalIds).toHaveLength(2);
        expect(result.assistantMessage.content).toContain('Применено автоматически (доверенный режим).');

        const stored = await service.listProposals({ projectId: 'story-project-1' });
        expect(stored).toHaveLength(2);
        expect(stored.every((proposal) => proposal.status === 'accepted')).toBe(true);
        expect(stored.every((proposal) => proposal.appliedAt !== null)).toBe(true);
      });
    });

    describe('library scope (снос пикера проектов на /library*)', () => {
      function libraryContainerProject(overrides: Partial<ProjectRow> = {}): ProjectRow {
        return projectRow({
          id: 'library-project-1',
          title: 'Библиотека (служебный тред соавтора)',
          settings_json: { systemRole: 'copilot-library' },
          ...overrides,
        });
      }

      // Тред должен принадлежать library-project-1 (requireCopilotThread сверяет project_id) — по
      // умолчанию createRepositoriesMock даёт тред story-project-1, поэтому каждый тест этого блока
      // передаёт свою sessions Map.
      function libraryThreadSessions(): Map<string, SessionRow> {
        return new Map([['thread-1', threadSessionRow({ project_id: 'library-project-1' })]]);
      }

      it('calls the dispatcher with the library system prompt and the library snapshot block, not the project one', async () => {
        const project = libraryContainerProject();
        const { repositories } = createRepositoriesMock({
          project,
          sessions: libraryThreadSessions(),
          libraryTemplates: [
            {
              key: 'combat_style',
              label: 'Боевой стиль',
              kind_id: 'character',
              field_type: 'tag_list',
              is_nsfw: false,
              settings_json: {},
            },
          ],
          libraryGroups: [
            { key: 'appearance', label: 'Облик', kind_id: 'character', is_system: true },
          ],
        });
        const { adapter, completeChat } = adapterReturning(
          JSON.stringify({ action: 'reply', text: 'Какой шаблон предложить?' }),
        );
        const service = createCopilotServiceForTest({ repositories, adapter });

        await service.sendTurn(
          { projectId: 'library-project-1', threadSessionId: 'thread-1', content: 'Что тут можно?' },
          () => {},
        );

        expect(completeChat).toHaveBeenCalledTimes(1);
        const [call] = completeChat.mock.calls;
        const messages = (call as [{ messages: readonly { role: string; content: string }[] }])[0].messages;
        const systemMessage = messages.find((message) => message.role === 'system');
        const userMessage = messages.find((message) => message.role === 'user');

        expect(systemMessage?.content).toContain('ГЛОБАЛЬНОЙ библиотеки атрибутов');
        expect(systemMessage?.content).not.toContain('интерактивной истории');
        expect(userMessage?.content).toContain('Глобальная библиотека атрибутов');
        expect(userMessage?.content).toContain('combat_style');
        expect(userMessage?.content).toContain('Облик');
        // Проектного снапшота (директория сущностей/чек-лист/сцены) в library-режиме нет вовсе.
        expect(userMessage?.content).not.toContain('[Сущности проекта]');
      });

      it('degrades a non-attribute-template.create operation from the dispatcher into a polite reply (no operation runs)', async () => {
        const project = libraryContainerProject();
        const { repositories } = createRepositoriesMock({ project, sessions: libraryThreadSessions() });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'entity.create',
            kindId: 'character',
            instruction: 'Создай персонажа.',
          }),
        );
        const service = createCopilotServiceForTest({ repositories, adapter });

        const result = await service.sendTurn(
          { projectId: 'library-project-1', threadSessionId: 'thread-1', content: 'Создай персонажа.' },
          () => {},
        );

        expect(result.proposalIds).toEqual([]);
        expect(result.assistantMessage.content).toContain(
          'В библиотеке доступно только создание шаблонов атрибутов',
        );

        const stored = await repositories.copilotProposals.listByProject({
          projectId: 'library-project-1',
        });
        expect(stored).toHaveLength(0);
      });

      it('allows attribute-template.create through and produces a proposal, same as a project-scoped thread would', async () => {
        const project = libraryContainerProject();
        const { repositories } = createRepositoriesMock({ project, sessions: libraryThreadSessions() });
        const { adapter } = adapterReturning(
          JSON.stringify({
            action: 'operation',
            operation: 'attribute-template.create',
            instruction: 'Предложи шаблон «Боевой стиль».',
          }),
          JSON.stringify({ key: 'combat_style', label: 'Боевой стиль' }),
        );
        const service = createCopilotServiceForTest({ repositories, adapter });

        const result = await service.sendTurn(
          {
            projectId: 'library-project-1',
            threadSessionId: 'thread-1',
            content: 'Предложи шаблон «Боевой стиль».',
          },
          () => {},
        );

        expect(result.proposalIds).toHaveLength(1);

        const [proposal] = await service.listProposals({ projectId: 'library-project-1' });
        expect(proposal).toMatchObject({ kind: 'attribute-template.create' });
      });
    });
  });

  describe('deleteThread', () => {
    it('deletes the thread session (messages + proposals cascade at the DB) and returns deleted:true', async () => {
      const { repositories, sessionsRepo, sessions } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });

      const result = await service.deleteThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(result).toEqual({ deleted: true });
      expect(sessionsRepo.deleteSession).toHaveBeenCalledWith('thread-1');
      expect(sessions.has('thread-1')).toBe(false);
    });

    it('rejects deleting a thread that belongs to another project, writing nothing', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ project_id: 'other-project' })],
      ]);
      const { repositories, sessionsRepo } = createRepositoriesMock({ sessions });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.deleteThread({ projectId: 'story-project-1', threadSessionId: 'thread-1' }),
      ).rejects.toThrow('Тред соавтора недоступен');
      expect(sessionsRepo.deleteSession).not.toHaveBeenCalled();
    });

    it('rejects deleting a non-copilot-thread session', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ settings_json: { sessionKind: 'scene' } })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions });
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.deleteThread({ projectId: 'story-project-1', threadSessionId: 'thread-1' }),
      ).rejects.toThrow('не является тредом соавтора');
    });
  });

  describe('cancelTurn', () => {
    it('returns cancelled:false when no turn is in flight', async () => {
      const { repositories } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });

      const result = await service.cancelTurn({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(result).toEqual({ cancelled: false });
    });

    it('cancels an in-flight turn: the running turn resolves as a neutral stop (completed, not failed)', async () => {
      const { repositories } = createRepositoriesMock();
      const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
      // Диспетчерский completeChat зависает, пока ход не оборвут signal'ом — так тестируем отмену
      // выполняющегося хода без гонки на таймингах.
      const completeChat = vi.fn(
        (request: { signal?: AbortSignal }) =>
          new Promise<ProviderChatCompletionResult>((_resolve, reject) => {
            const signal = request.signal;

            if (signal?.aborted === true) {
              reject(abortError());
              return;
            }

            signal?.addEventListener('abort', () => reject(abortError()));
          }),
      );
      const adapter = { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
      const service = createCopilotServiceForTest({ repositories, adapter });
      const events: unknown[] = [];

      const turnPromise = service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'подумай подольше' },
        (event) => events.push(event),
      );

      // Ждём, пока диспетчерский completeChat реально стартует (ход уже зарегистрирован в реестре).
      await vi.waitFor(() => expect(completeChat).toHaveBeenCalled());

      const cancelResult = await service.cancelTurn({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });
      expect(cancelResult).toEqual({ cancelled: true });

      const result = await turnPromise;
      expect(result.assistantMessage.content).toBe('Ход остановлен.');
      expect(result.assistantMessage.status).toBe('complete');
      expect(result.proposalIds).toEqual([]);
      // Завершение — completed (нейтральная остановка), НЕ failed.
      expect((events[events.length - 1] as { type: string }).type).toBe('completed');
      expect(events.some((event) => (event as { type: string }).type === 'failed')).toBe(false);
    });

    it('tolerates the assistant message being cascaded away mid-abort (thread deleted during a turn): the turn still resolves, not rejects', async () => {
      const { repositories } = createRepositoriesMock();
      const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
      const completeChat = vi.fn(
        (request: { signal?: AbortSignal }) =>
          new Promise<ProviderChatCompletionResult>((_resolve, reject) => {
            const signal = request.signal;

            if (signal?.aborted === true) {
              reject(abortError());
              return;
            }

            signal?.addEventListener('abort', () => reject(abortError()));
          }),
      );
      const adapter = { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
      const service = createCopilotServiceForTest({ repositories, adapter });

      // Симулируем каскадный снос сообщения (deleteThread во время хода): первый updateMessage —
      // именно запись abort-ветки «Ход остановлен.» — бросает, как executeTakeFirstOrThrow при
      // снесённой строке. Guard в abort-ветке обязан это стерпеть и всё равно резолвить ход.
      (repositories.messages.updateMessage as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async () => {
          throw new Error('no result');
        },
      );

      const turnPromise = service.sendTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', content: 'думай' },
        () => {},
      );
      await vi.waitFor(() => expect(completeChat).toHaveBeenCalled());
      await service.cancelTurn({ projectId: 'story-project-1', threadSessionId: 'thread-1' });

      // Ключевое: промис хода РЕЗОЛВИТСЯ, несмотря на брошенный updateMessage (не reject).
      const result = await turnPromise;
      expect(result.proposalIds).toEqual([]);
      expect(result.assistantMessage).toBeDefined();
    });
  });

  describe('regenerateTurn', () => {
    async function seedFinishedTurn(repositories: Repositories): Promise<{ assistantId: string }> {
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'user',
        content: 'Создай антагониста.',
        status: 'complete',
      });
      const assistant = await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'assistant',
        content: 'Старый ответ.',
        status: 'complete',
      });

      return { assistantId: assistant.id };
    }

    it('regenerates the last turn in place: reuses the prior author message, resets the assistant message, drops only non-accepted proposals', async () => {
      const { repositories, copilotProposalsRepo, proposals } = createRepositoriesMock({
        proposals: new Map(),
      });
      const { assistantId } = await seedFinishedTurn(repositories);
      proposals.set(
        'p-pending',
        proposalRow({ id: 'p-pending', message_id: assistantId, status: 'pending' }),
      );
      proposals.set(
        'p-accepted',
        proposalRow({ id: 'p-accepted', message_id: assistantId, status: 'accepted' }),
      );
      const { adapter } = adapterReturning(JSON.stringify({ action: 'reply', text: 'Новый ответ.' }));
      const service = createCopilotServiceForTest({ repositories, adapter });
      const events: unknown[] = [];

      const result = await service.regenerateTurn(
        { projectId: 'story-project-1', threadSessionId: 'thread-1', assistantMessageId: assistantId },
        (event) => events.push(event),
      );

      // То же assistant-сообщение (тот же id), новый контент.
      expect(result.assistantMessage.id).toBe(assistantId);
      expect(result.assistantMessage.content).toBe('Новый ответ.');
      // Сообщение автора НЕ задвоилось.
      const stored = await repositories.messages.listRecentMessages('thread-1', 30);
      expect(stored.filter((message) => message.role === 'user')).toHaveLength(1);
      // Непринятое предложение снесено, принятое — осталось.
      expect(copilotProposalsRepo.deleteByMessage).toHaveBeenCalledWith({
        messageId: assistantId,
        keepAccepted: true,
      });
      expect(proposals.has('p-pending')).toBe(false);
      expect(proposals.has('p-accepted')).toBe(true);
      // Стрим прошёл обычную последовательность.
      expect((events[0] as { type: string }).type).toBe('started');
      expect((events[events.length - 1] as { type: string }).type).toBe('completed');
    });

    it('rejects when the assistant message is not found', async () => {
      const { repositories } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });

      await expect(
        service.regenerateTurn(
          {
            projectId: 'story-project-1',
            threadSessionId: 'thread-1',
            assistantMessageId: 'missing-message',
          },
          () => {},
        ),
      ).rejects.toThrow('Сообщение хода недоступно для повтора.');
    });

    it('rejects regenerating a non-last turn — only the last turn is retriable (guards a raw-RPC middle-turn regenerate)', async () => {
      const { repositories } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });
      // Лента [U1, A1, U2, A2]: перегенерация A1 (не последнего) должна отклоняться.
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'user',
        content: 'U1',
        status: 'complete',
      });
      const a1 = await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'assistant',
        content: 'A1',
        status: 'complete',
      });
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'user',
        content: 'U2',
        status: 'complete',
      });
      await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'assistant',
        content: 'A2',
        status: 'complete',
      });

      await expect(
        service.regenerateTurn(
          { projectId: 'story-project-1', threadSessionId: 'thread-1', assistantMessageId: a1.id },
          () => {},
        ),
      ).rejects.toThrow('Повторить можно только последний ход');
    });

    it('rejects when there is no preceding author message to reuse', async () => {
      const { repositories } = createRepositoriesMock();
      const service = createCopilotServiceForTest({ repositories });
      const assistant = await repositories.messages.appendMessage({
        projectId: 'story-project-1',
        sessionId: 'thread-1',
        role: 'assistant',
        content: 'Одинокий ответ без вопроса.',
        status: 'complete',
      });

      await expect(
        service.regenerateTurn(
          {
            projectId: 'story-project-1',
            threadSessionId: 'thread-1',
            assistantMessageId: assistant.id,
          },
          () => {},
        ),
      ).rejects.toThrow('Нет исходного сообщения автора для повтора.');
    });
  });
});
