import { vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type {
  MemoryCandidateRow,
  MemoryItemRow,
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryEntityRow,
  SummaryRow,
} from '@main/db/schema';
import {
  storyCompletionGatheringSchema,
  storyCompletionGatheringSectionIds,
  type StoryCompletionGathering,
  type StoryCompletionGatheringSectionId,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';

export const timestamp = '2026-05-24T10:00:00.000Z';

export function createRepositoriesMock(
  input: {
    readonly hasActiveMessages?: boolean;
    readonly project?: ProjectRow | null;
    readonly session?: SessionRow | null;
    readonly fileProjectId?: string;
    readonly memoryProjectId?: string;
    readonly memoryStatus?: 'active' | 'archived' | 'deleted';
    readonly sessionMemory?: readonly MemoryItemRow[];
    readonly projectMemory?: readonly MemoryItemRow[];
    readonly memoryCandidates?: readonly MemoryCandidateRow[];
    readonly recentMessages?: MessageRow[];
    readonly sceneCheckpoints?: SummaryRow[];
    readonly storyEntities?: readonly StoryEntityRow[];
    // Ф1 (00plans/story-stress-gripes-plan.md, G-E): переопределяет живой стейт-снапшот сцены —
    // по умолчанию `{}` (не парсится storyMechanicsStateSchema → turnCount падает в fallback по
    // recentMessages). Передай валидный state_json со scene.turnCount, чтобы проверить приоритетный
    // путь чтения длины сцены для адаптивного капа canonEvents.
    readonly sceneStateJson?: unknown;
  } = {},
) {
  const project = input.project === undefined ? projectRow() : input.project;
  const session = input.session === undefined ? sessionRow() : input.session;
  const projects = {
    getProject: vi.fn().mockResolvedValue(project),
    withProjectIndexingLock: vi.fn(async (_projectId: string, operation: () => Promise<unknown>) =>
      operation(),
    ),
  };
  const files = {
    getFile: vi.fn(async (id: string) => ({
      id,
      project_id: input.fileProjectId ?? 'story-project-1',
    })),
  };
  const memory = {
    getMemoryItem: vi.fn(async (id: string) => ({
      id,
      project_id: input.memoryProjectId ?? 'story-project-1',
      status: input.memoryStatus ?? 'active',
    })),
    listActiveMemory: vi.fn(async (listInput: { readonly scopeType: string }) => {
      if (listInput.scopeType === 'project') {
        return input.projectMemory ?? [];
      }

      return input.sessionMemory ?? [memoryItemRow()];
    }),
    listCandidates: vi.fn(async () => input.memoryCandidates ?? []),
  };
  const messages = {
    withSessionMessageOrderLock: vi.fn(
      async (_sessionId: string, operation: () => Promise<unknown>) => operation(),
    ),
    hasActiveMessagesForSession: vi.fn(async () => input.hasActiveMessages ?? false),
    listRecentMessages: vi.fn(async () => input.recentMessages ?? defaultRecentMessages()),
    getMessage: vi.fn(async (id: string) => {
      const messages = input.recentMessages ?? defaultRecentMessages();

      return messages.find((message) => message.id === id) ?? null;
    }),
  };
  const storyState = {
    getCurrentSnapshot: vi.fn(async () => ({
      id: 'snapshot-1',
      project_id: 'story-project-1',
      session_id: 'scene-1',
      source_message_id: 'assistant-1',
      revision: 1,
      state_json: input.sceneStateJson ?? {},
      created_at: timestamp,
    })),
    applyGmStateEdit: vi.fn(async () => undefined),
  };
  const storyCodex = {
    listEntities: vi.fn(async () => input.storyEntities ?? []),
    listEvents: vi.fn(async () => [
      {
        id: 'event-session-1',
        project_id: 'story-project-1',
        session_id: 'scene-1',
        scene_key: 'Утро на кухне',
        story_time: 'утро',
        status: 'draft',
        summary: 'Анна оставила герою записку.',
        source_message_id: 'assistant-1',
        attributes_json: {},
        created_at: timestamp,
        entity_links: [],
      },
    ]),
  };
  const storyCompletion = {
    applyCompletionReview: vi.fn(
      async (applyInput: {
        readonly projectId: string;
        readonly sessionId: string;
        readonly expectedReviewUpdatedAt: string;
        readonly settings: unknown;
        readonly memoryPromotions: readonly {
          readonly id?: string;
          readonly content?: string;
          readonly type?: string;
          readonly priority?: number;
          readonly pinned?: boolean;
          readonly confidence?: number | null;
        }[];
        readonly memoryReflections?: readonly {
          readonly id?: string;
          readonly content?: string;
          readonly type?: string;
          readonly priority?: number;
          readonly pinned?: boolean;
          readonly confidence?: number | null;
        }[];
        readonly storyEvents: readonly {
          readonly id?: string;
          readonly summary?: string;
          readonly sceneKey?: string | null;
          readonly storyTime?: string | null;
          readonly attributes?: unknown;
          readonly entityLinks?: readonly unknown[];
        }[];
      }) => ({
        session: sessionRow({
          id: applyInput.sessionId,
          project_id: applyInput.projectId,
          settings_json: applyInput.settings,
        }),
        memoryItems: [
          ...applyInput.memoryPromotions.map((promotion, index) => ({
            id: promotion.id ?? `memory-created-${index + 1}`,
            scope_type: 'project',
            project_id: applyInput.projectId,
            session_id: null,
            type: promotion.type ?? 'project-state',
            status: 'active',
            priority: promotion.priority ?? 2,
            content: promotion.content ?? 'Анна доверяет герою чуть больше.',
            source_type: 'summary',
            source_message_id: null,
            source_file_id: null,
            pinned: promotion.pinned ?? true,
            confidence: promotion.confidence ?? 0.8,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          })),
          ...(applyInput.memoryReflections ?? []).map((reflection, index) => ({
            id: reflection.id ?? `memory-reflection-created-${index + 1}`,
            scope_type: 'project',
            project_id: applyInput.projectId,
            session_id: null,
            type: reflection.type ?? 'project-state',
            status: 'active',
            priority: reflection.priority ?? 2,
            content: reflection.content ?? 'Анна доверяет герою чуть больше.',
            source_type: 'summary',
            source_message_id: null,
            source_file_id: null,
            pinned: reflection.pinned ?? true,
            confidence: reflection.confidence ?? 0.8,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          })),
        ],
        storyEvents: applyInput.storyEvents.map((eventInput, index) => ({
          id: eventInput.id ?? `event-created-${index + 1}`,
          project_id: applyInput.projectId,
          session_id: null,
          scene_key: eventInput.sceneKey ?? null,
          story_time: eventInput.storyTime ?? null,
          status: 'canon',
          summary: eventInput.summary ?? 'Анна и герой договорились поговорить позже.',
          source_message_id: null,
          attributes_json: eventInput.attributes ?? {},
          created_at: timestamp,
          entity_links: [],
        })),
      }),
    ),
  };
  const storySceneReset = {
    resetGeneratedData: vi.fn(
      async (resetInput: {
        readonly projectId: string;
        readonly sessionId: string;
        readonly buildSettings: (currentSettingsJson: unknown) => unknown;
      }) => ({
        // Зеркалит продовую транзакцию: buildSettings зовётся с сырым settings_json сессии
        // (forUpdate-чтение под локом), результат пишется в строку.
        session: sessionRow({
          id: resetInput.sessionId,
          project_id: resetInput.projectId,
          settings_json: resetInput.buildSettings(
            session?.settings_json ?? {},
          ) as SessionRow['settings_json'],
          last_message_at: null,
        }),
        // string[]-аннотация, чтобы тесты могли подменять результат mockResolvedValueOnce'ом с
        // реальными id (иначе вывод типов даёт never[]).
        deletedMemoryItemIds: [] as string[],
        revert: {
          removedRevisions: 0,
          archivedEntities: 0,
          archivedRelations: 0,
          deletedSubjectiveStates: 0,
          restoredTargets: 0,
          skippedDiverged: 0,
        },
      }),
    ),
  };
  const storyEntityRevisions = {
    revertScene: vi.fn(async () => ({
      removedRevisions: 0,
      archivedEntities: 0,
      archivedRelations: 0,
      deletedSubjectiveStates: 0,
      restoredTargets: 0,
      skippedDiverged: 0,
    })),
  };
  const summaries = {
    listStorySceneCheckpoints: vi.fn(async () => input.sceneCheckpoints ?? []),
    createSummary: vi.fn(async (createInput) =>
      sceneCheckpointSummary({
        id: 'checkpoint-completion-tail',
        project_id: createInput.projectId,
        session_id: createInput.sessionId ?? null,
        content: createInput.content,
        range_start_message_id: createInput.rangeStartMessageId ?? null,
        range_end_message_id: createInput.rangeEndMessageId ?? null,
        metadata_json: createInput.metadata ?? {},
      }),
    ),
  };
  const sessions = {
    createSession: vi.fn(async (createInput) =>
      sessionRow({
        id: 'scene-created',
        project_id: createInput.projectId,
        title: createInput.title,
        settings_json: createInput.settings,
      }),
    ),
    getSession: vi.fn().mockResolvedValue(session),
    updateSession: vi.fn(async (updateInput) =>
      sessionRow({
        id: updateInput.id,
        project_id: session?.project_id ?? 'story-project-1',
        settings_json: updateInput.settings,
      }),
    ),
  };

  return {
    projects,
    files,
    memory,
    messages,
    sessions,
    summaries,
    storyCodex,
    storyCompletion,
    storyEntityRevisions,
    storySceneReset,
    storyState,
    repositories: {
      files,
      memory,
      messages,
      projects,
      sessions,
      storyCodex,
      storyCompletion,
      storyEntityRevisions,
      storySceneReset,
      storyState,
      summaries,
    } as unknown as Repositories,
  };
}

export function storyEntityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'character-anna',
    project_id: 'story-project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'CH_ANNA_1',
    summary: 'Говорит спокойно.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

export function sceneCheckpointSummary(overrides: Partial<SummaryRow> = {}): SummaryRow {
  return {
    id: 'checkpoint-summary-1',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    kind: 'range',
    status: 'active',
    content: 'Артем раздражен дорогой, а Алина старается удержать разговор спокойным.',
    range_start_message_id: 'user-1',
    range_end_message_id: 'assistant-1',
    metadata_json: {
      domain: 'story-scene-checkpoint',
      formatVersion: 1,
      reviewStatus: 'approved',
      editedByUser: false,
      excludedFromCompletion: false,
      source: 'background',
    },
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

// Ф1 (00plans/story-stress-gripes-plan.md, G-E): минимальный валидный storyMechanicsStateSchema
// state_json для тестов приоритетного пути resolveCompletionTurnCount (scene.turnCount из живого
// снапшота). Без turnCount в overrides поле опускается — как у старых снапшотов без Ф1 turn-taking.
export function storySceneStateJson(overrides: { readonly turnCount?: number } = {}): unknown {
  return {
    version: 1,
    stats: [],
    flags: {},
    scene: {
      location: 'Кухня',
      participants: [],
      timeBlock: null,
      toneTags: [],
      objective: null,
      ...(overrides.turnCount === undefined ? {} : { turnCount: overrides.turnCount }),
    },
  };
}

export function defaultRecentMessages(): MessageRow[] {
  return [
    messageRow({
      id: 'user-1',
      role: 'user',
      content: 'Я захожу на кухню.',
      order_index: 0,
    }),
    messageRow({
      id: 'assistant-1',
      role: 'assistant',
      content: 'Анна ставит чашку на стол.',
      order_index: 1,
    }),
  ];
}

export function messageRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'message-1',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    order_index: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Анна ставит чашку на стол.',
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

export function memoryCandidateRow(
  overrides: Partial<MemoryCandidateRow> = {},
): MemoryCandidateRow {
  return {
    id: 'candidate-1',
    scope_type: 'session',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    type: 'session-state',
    content: 'Анна спрятала синюю чашку у фонтана.',
    confidence: 0.8,
    source_type: 'message',
    source_message_id: 'assistant-1',
    source_file_id: null,
    status: 'pending',
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

export function memoryItemRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: 'memory-session-1',
    scope_type: 'session',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    type: 'session-state',
    status: 'active',
    priority: 1,
    content: 'Анна чуть больше доверяет герою.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: 0.8,
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

export function sceneSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return sessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    ...overrides,
  });
}

export function readySceneSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return sessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        readyAt: timestamp,
        sceneSetup: preparedSceneSetup(),
      },
    },
    ...overrides,
  });
}

export function completedSceneSessionRow(review: StoryCompletionReviewPacket): SessionRow {
  return readySceneSessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'completed',
        preparationRequired: false,
        completedAt: timestamp,
        completionReview: review,
      },
    },
  });
}

export function preparedSceneSetup() {
  return {
    confirmed: true,
    confirmedAt: timestamp,
    location: 'Кухня',
    locationEntityId: null,
    participants: ['hero'],
    openingSituation: 'Чайник свистит.',
    possibleDevelopments: [],
    softLengthTarget: {
      unit: 'turns',
      value: null,
      note: '',
    },
    references: {
      fileIds: [],
      memoryItemIds: [],
      storyEntityIds: [],
      storyEventIds: [],
    },
  };
}

export function completionReviewPacket(
  overrides: Partial<StoryCompletionReviewPacket> = {},
): StoryCompletionReviewPacket {
  const packet: StoryCompletionReviewPacket = {
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: {
      lastMessageId: 'assistant-1',
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Анна и герой договорились поговорить позже.',
      decision: 'approved',
    },
    memoryPromotions: [
      {
        id: 'memory-proposal-1',
        source: 'session-memory',
        sourceMemoryItemId: 'memory-session-1',
        content: 'Анна доверяет герою чуть больше.',
        type: 'project-state',
        priority: 1,
        pinned: false,
        confidence: 0.8,
        decision: 'approved',
        subject: {
          kind: 'character',
          entityId: 'character-anna',
          label: 'Анна',
          refSlug: 'CH_ANNA_1',
          memberEntityIds: ['character-anna'],
        },
      },
    ],
    memoryReflections: [],
    canonEvents: [
      {
        id: 'canon-proposal-1',
        sourceEventId: 'event-session-1',
        summary: 'Анна оставила герою записку.',
        storyTime: 'утро',
        sceneKey: 'Утро на кухне',
        entityLinks: [],
        decision: 'approved',
      },
    ],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };

  return {
    ...packet,
    ...overrides,
  };
}

// Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): фикстура для
// settings.story.completionGathering. Строится через реальную zod-схему (как продовое
// createInitialCompletionGathering), чтобы любая правка/расширение схемы не могла молча разойтись
// с формой, которую собирают тесты — safeParse внутри requireStorySceneSession упал бы иначе.
export function completionGatheringFixture(
  overrides: {
    readonly id?: string;
    readonly resumePhase?: 'ready' | 'playing';
    readonly sourceLastMessageId?: string | null;
    readonly turnCount?: number;
    readonly sections?: Partial<
      Record<StoryCompletionGatheringSectionId, { status: string; error?: string; updatedAt?: string }>
    >;
    readonly partials?: Record<string, unknown>;
  } = {},
): StoryCompletionGathering {
  const baseSections = Object.fromEntries(
    storyCompletionGatheringSectionIds.map((id) => [id, { status: 'pending', updatedAt: timestamp }]),
  );

  return storyCompletionGatheringSchema.parse({
    version: 1,
    id: overrides.id ?? 'gathering-1',
    startedAt: timestamp,
    updatedAt: timestamp,
    sourceLastMessageId:
      overrides.sourceLastMessageId === undefined ? 'assistant-1' : overrides.sourceLastMessageId,
    resumePhase: overrides.resumePhase ?? 'playing',
    turnCount: overrides.turnCount ?? 2,
    sections: {
      ...baseSections,
      ...Object.fromEntries(
        Object.entries(overrides.sections ?? {}).map(([id, section]) => [
          id,
          { updatedAt: timestamp, ...section },
        ]),
      ),
    },
    partials: overrides.partials ?? {},
  });
}

// Сцена в фазе 'completing' (экран сбора активен) — правки и ходы заморожены.
export function completingSceneSessionRow(
  gathering: StoryCompletionGathering,
  sessionOverrides: Partial<SessionRow> = {},
): SessionRow {
  return sessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'completing',
        preparationRequired: false,
        readyAt: timestamp,
        sceneSetup: preparedSceneSetup(),
        completionGathering: gathering,
      },
    },
    ...sessionOverrides,
  });
}

export function sceneWithPreparedSetup(
  setupOverrides: Partial<{
    readonly references: {
      readonly fileIds: readonly string[];
      readonly memoryItemIds: readonly string[];
      readonly storyEntityIds: readonly string[];
      readonly storyEventIds: readonly string[];
    };
  }> = {},
): SessionRow {
  return sessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: {
          confirmed: false,
          confirmedAt: null,
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          possibleDevelopments: [],
          softLengthTarget: {
            unit: 'turns',
            value: null,
            note: '',
          },
          references: setupOverrides.references ?? {
            fileIds: [],
            memoryItemIds: [],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      },
    },
  });
}

export function projectRow(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: 'story-project-1',
    type: 'interactive-story',
    title: 'Тихий город',
    language: 'ru',
    nsfw: false,
    tags_json: [],
    status: 'active',
    provider_id: null,
    chat_model_id: null,
    embedding_model_id: null,
    reranker_model_id: null,
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    last_opened_at: null,
    ...overrides,
  };
}

export function sessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'scene-1',
    project_id: 'story-project-1',
    title: 'Завтрак',
    status: 'active',
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    last_message_at: null,
    ...overrides,
  };
}
