import { z } from 'zod';
import { memorySettingsSchema } from '../memory-settings';
import { assistantRuntimeReasoningEffortSchema } from '../assistant-model-settings';
import {
  storyCanvasLayoutInputSchema,
  storyParametersInputSchema,
  storyProjectSetupDtoSchema,
  storyTemplateIdSchema,
  storySceneDraftPreparationInputSchema,
  storyScenePlayerRoleModeSchema,
  storySceneTempoSchema,
  storyInitiativeScaleSchema,
  storyVoiceScaleSchema,
  STORY_SCENE_MAX_REACTORS_DEFAULT,
  STORY_SCENE_MAX_REACTORS_MAX,
  STORY_SCENE_MAX_REACTORS_MIN,
} from '../story-settings';
import {
  storyCompletionReviewApplyInputSchema,
  storyCompletionReviewApplyStepInputSchema,
  storyCompletionReviewFinalizeInputSchema,
  storyCompletionReviewRegenerateAttributeChangeInputSchema,
  storyCompletionReviewRegenerateBeliefChangeInputSchema,
  storyCompletionReviewRegeneratePhantomChangeInputSchema,
  storyCompletionReviewRegenerateCanonFactInputSchema,
  storyCompletionReviewRegenerateMemoryReflectionInputSchema,
  storyCompletionReviewRegenerateRelationChangeInputSchema,
  storyCompletionReviewRegenerateStorylineInputSchema,
  storyCompletionReviewPacketSchema,
  storyCompletionReviewRegenerateSceneSummaryInputSchema,
  storyCompletionGatheringSchema,
  storyCompletionGatheringSectionIdSchema,
} from '../story-completion';
import {
  storySubjectiveKindSchema,
  storySubjectiveProposalStatusSchema,
  storySubjectiveSourceSchema,
  storySubjectiveValueSchema,
} from '../story-subjective';
import {
  MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES,
  storySceneChangeEntrySchema,
  storySceneConditionDeltaSchema,
  storySceneConditionSchema,
  storySceneGoalDeltaSchema,
  storySceneGoalSchema,
  storyScenePerceptionLogEntrySchema,
  storyScenePositionSchema,
} from '../story-state';
import {
  storyAttributeHistoryEntryDtoSchema,
  storyAttributeVisibilityMapSchema,
  storyCodexEntityDtoSchema,
  storyCodexEntityKindDtoSchema,
  storyCodexEventDtoSchema,
  storyCodexRelationDtoSchema,
  storyRelationHistoryEntryDtoSchema,
  storyEntityKindIdSchema,
  storyWritableEntityStatusSchema,
  storyWritableEventStatusSchema,
  storyReachSchema,
  storyWritableRelationStatusSchema,
} from '../story-codex';
import {
  storyProfileFieldCreateSchema,
  storyProfileFieldDtoSchema,
  storyProfileFieldPatchSchema,
} from '../story-profile-fields';
import {
  createStoryProfileFieldGroupInputSchema,
  deleteStoryProfileFieldGroupInputSchema,
  listStoryProfileFieldGroupsInputSchema,
  renameStoryProfileFieldGroupInputSchema,
  reorderStoryProfileFieldGroupsInputSchema,
  storyProfileFieldGroupDtoSchema,
} from '../story-profile-field-groups';
import {
  getStoryReadinessChecklistInputSchema,
  getStoryReadinessChecklistOutputSchema,
} from '../story-readiness';
import {
  copilotProposalDtoSchema,
  copilotProposalKindSchema,
  copilotProposalStatusSchema,
  copilotThreadDtoSchema,
  copilotThreadScopeInputSchema,
} from '../story-copilot';
import {
  storyAttributeLibraryCreateSchema,
  storyAttributeLibraryPatchSchema,
  storyAttributeLibraryTemplateDtoSchema,
} from '../story-attribute-library';
import {
  createStoryAttributeLibraryGroupInputSchema,
  deleteStoryAttributeLibraryGroupInputSchema,
  listStoryAttributeLibraryGroupsInputSchema,
  renameStoryAttributeLibraryGroupInputSchema,
  reorderStoryAttributeLibraryGroupsInputSchema,
  storyAttributeLibraryGroupDtoSchema,
} from '../story-attribute-library-groups';
import {
  regenerateStorySceneCheckpointInputSchema,
  storySceneCheckpointDtoSchema,
  storySceneCheckpointItemScopeInputSchema,
  storySceneCheckpointScopeInputSchema,
  updateStorySceneCheckpointInputSchema,
} from '../story-scene-checkpoints';
import { jsonValueSchema } from './json';

const entityIdSchema = z.string().trim().min(1).max(160);
const nonEmptyTextSchema = z.string().trim().min(1);
const isoTimestampSchema = z.string().trim().min(1);
const nullableIsoTimestampSchema = isoTimestampSchema.nullable();
const emptyPayloadSchema = z.undefined().optional();
const projectAiChatKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z][a-z0-9-]*$/u);

const runtimeChatSettingsInputSchema = z
  .object({
    providerId: entityIdSchema,
    chatModelId: entityIdSchema,
    frequencyPenalty: z.number().min(-2).max(2).optional(),
    maxTokens: z.number().int().min(1).max(32768).optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    reasoningEffort: assistantRuntimeReasoningEffortSchema.optional(),
    repeatPenalty: z.number().min(0.8).max(2).optional(),
    temperature: z.number().min(0).max(2).optional(),
    topK: z.number().int().min(1).max(500).optional(),
    topP: z.number().min(0.01).max(1).optional(),
  })
  .strict();
const chatRuntimeContextModeSchema = z.enum(['session', 'stateless']);

export const projectTypeSchema = z.enum(['chat', 'interactive-story', 'roleplay']);
export const projectStatusSchema = z.enum(['active', 'archived']);
export const messageRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);
export const messageStatusSchema = z.enum(['pending', 'streaming', 'complete', 'error']);
export const providerKindSchema = z.enum(['mock', 'openai-compatible']);
export const providerModelTypeSchema = z.enum(['chat', 'embedding', 'vision', 'reranker']);
export const fileKindSchema = z.enum(['unknown', 'rag-text', 'image-attachment']);
export const fileStatusSchema = z.enum([
  'registered',
  'parsing',
  'chunking',
  'embedding',
  'indexed',
  'error',
]);
export const healthToneSchema = z.enum(['ok', 'warning', 'error']);
export const journalLevelSchema = z.enum(['trace', 'debug', 'info', 'warn', 'error']);
export const journalSourceSchema = z.enum([
  'main',
  'preload',
  'renderer',
  'ipc',
  'job',
  'provider',
  'file-vault',
  'qdrant',
  'db',
]);
export const serviceHealthSchema = z
  .object({
    status: healthToneSchema,
  })
  .strict();
export const jobStatusSchema = z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
export const jobScopeSchema = z.enum(['app', 'project', 'session', 'file']);
export const memoryScopeSchema = z.enum(['user', 'project', 'session', 'file']);
export const memoryTypeSchema = z.enum([
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
]);
export const memoryItemStatusSchema = z.enum(['active', 'archived', 'deleted']);
export const memoryCandidateStatusSchema = z.enum(['pending', 'approved', 'rejected', 'edited']);
export const memorySourceTypeSchema = z.enum(['manual', 'message', 'file', 'summary']);
export const memoryCandidateSourceTypeSchema = z.enum(['message', 'file', 'summary']);

export const setupProviderModeSchema = z.enum(['skip', 'openai-compatible']);
export const providerLocationSchema = z.enum(['local', 'external']);
export const appSettingKeySchema = z.enum(['configured', 'locale', 'theme', 'memorySettings']);

export const userFacingErrorSchema = z
  .object({
    code: z.enum(['validation', 'not_found', 'conflict', 'unavailable', 'internal']),
    message: nonEmptyTextSchema,
    fieldErrors: z
      .array(
        z
          .object({
            path: z.string(),
            message: z.string(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

export const providerCapabilitySummarySchema = z
  .object({
    providers: z
      .object({
        configured: z.boolean(),
        count: z.number().int().nonnegative(),
        enabledCount: z.number().int().nonnegative(),
      })
      .strict(),
    models: z
      .object({
        chatConfigured: z.boolean(),
        chatCount: z.number().int().nonnegative(),
      })
      .strict(),
    embeddings: z
      .object({
        configured: z.boolean(),
        count: z.number().int().nonnegative(),
      })
      .strict(),
    vision: z
      .object({
        available: z.boolean(),
        count: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const setupStatusDtoSchema = providerCapabilitySummarySchema
  .extend({
    configured: z.boolean(),
    locale: z.literal('ru'),
    dataDirectory: z.string().trim().min(1),
    databasePath: z.string().trim().min(1),
  })
  .strict();

const providerCapabilityOverrideSchema = z
  .object({
    modelType: providerModelTypeSchema.optional(),
    supportsStreaming: z.boolean().optional(),
    supportsVision: z.boolean().optional(),
    supportsEmbeddings: z.boolean().optional(),
    contextWindow: z.number().int().positive().nullable().optional(),
  })
  .strict();

const openAiCompatibleBaseUrlSchema = z
  .string()
  .trim()
  .url()
  .transform((value) => value.replace(/\/+$/, ''));

export const OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL = '__keep_existing__';

const openAiCompatibleProviderFieldsSchema = z
  .object({
    name: nonEmptyTextSchema,
    baseUrl: openAiCompatibleBaseUrlSchema.default('https://api.openai.com/v1'),
    apiKey: z.string().trim().default(''),
    providerLocation: providerLocationSchema.default('local'),
    enabled: z.boolean().default(true),
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    externalDataNoticeAccepted: z.boolean().default(false),
    capabilityOverrides: z.record(nonEmptyTextSchema, providerCapabilityOverrideSchema).default({}),
  })
  .strict();

export const saveOpenAiCompatibleProviderInputSchema =
  openAiCompatibleProviderFieldsSchema.superRefine((input, ctx) => {
    if (input.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL) {
      ctx.addIssue({
        code: 'custom',
        message: 'API key preservation sentinel cannot be used when creating a provider.',
        path: ['apiKey'],
      });
    }

    if (input.providerLocation !== 'external') {
      return;
    }

    if (input.apiKey.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'External providers require an API key.',
        path: ['apiKey'],
      });
    }

    if (!input.externalDataNoticeAccepted) {
      ctx.addIssue({
        code: 'custom',
        message: 'External provider notice must be accepted.',
        path: ['externalDataNoticeAccepted'],
      });
    }
  });

export const probeOpenAiCompatibleProviderInputSchema = openAiCompatibleProviderFieldsSchema
  .extend({
    providerId: entityIdSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const preservesExistingKey = input.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL;

    if (preservesExistingKey && !input.providerId) {
      ctx.addIssue({
        code: 'custom',
        message: 'Existing provider id is required to preserve an API key.',
        path: ['providerId'],
      });
    }

    if (input.providerLocation !== 'external') {
      return;
    }

    if (input.apiKey.length === 0 && !preservesExistingKey) {
      ctx.addIssue({
        code: 'custom',
        message: 'External providers require an API key.',
        path: ['apiKey'],
      });
    }

    if (!input.externalDataNoticeAccepted) {
      ctx.addIssue({
        code: 'custom',
        message: 'External provider notice must be accepted.',
        path: ['externalDataNoticeAccepted'],
      });
    }
  });

export const updateOpenAiCompatibleProviderInputSchema = openAiCompatibleProviderFieldsSchema
  .extend({
    providerId: entityIdSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.providerLocation !== 'external') {
      return;
    }

    const preservesExistingKey = input.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL;

    if (input.apiKey.length === 0 && !preservesExistingKey) {
      ctx.addIssue({
        code: 'custom',
        message: 'External providers require an API key.',
        path: ['apiKey'],
      });
    }

    if (!input.externalDataNoticeAccepted) {
      ctx.addIssue({
        code: 'custom',
        message: 'External provider notice must be accepted.',
        path: ['externalDataNoticeAccepted'],
      });
    }
  });

export const setProviderEnabledInputSchema = z
  .object({
    providerId: entityIdSchema,
    enabled: z.boolean(),
  })
  .strict();

export const probeOpenAiCompatibleProviderResultSchema = z
  .object({
    modelCount: z.number().int().nonnegative(),
    chatModelCount: z.number().int().nonnegative(),
  })
  .strict();

const completeSetupBaseSchema = z
  .object({
    locale: z.literal('ru'),
    dataDirectoryConfirmed: z.literal(true),
  })
  .strict();

const completeSetupSkipInputSchema = completeSetupBaseSchema
  .extend({
    providerMode: z.literal('skip'),
  })
  .strict();

const completeSetupOpenAiCompatibleInputSchema = completeSetupBaseSchema
  .extend({
    providerMode: z.literal('openai-compatible'),
    openAiCompatibleProvider: saveOpenAiCompatibleProviderInputSchema,
  })
  .strict();

export const completeSetupInputSchema = z.discriminatedUnion('providerMode', [
  completeSetupOpenAiCompatibleInputSchema,
  completeSetupSkipInputSchema,
]);

export const appSettingDtoSchema = z
  .object({
    key: appSettingKeySchema,
    value: jsonValueSchema.nullable(),
  })
  .strict();

export const getAppSettingInputSchema = z
  .object({
    key: appSettingKeySchema,
  })
  .strict();

export const setAppSettingInputSchema = z.discriminatedUnion('key', [
  z
    .object({
      key: z.literal('memorySettings'),
      value: memorySettingsSchema,
    })
    .strict(),
  z
    .object({
      key: z.enum(['configured', 'locale', 'theme']),
      value: jsonValueSchema,
    })
    .strict(),
]);

export const projectDtoSchema = z
  .object({
    id: entityIdSchema,
    type: projectTypeSchema,
    title: nonEmptyTextSchema,
    language: nonEmptyTextSchema,
    nsfw: z.boolean(),
    tags: z.array(z.string()),
    status: projectStatusSchema,
    providerId: entityIdSchema.nullable(),
    chatModelId: entityIdSchema.nullable(),
    embeddingModelId: entityIdSchema.nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
    lastOpenedAt: nullableIsoTimestampSchema,
    storySetup: storyProjectSetupDtoSchema.optional(),
  })
  .strict();

export const listProjectsInputSchema = z
  .object({
    includeArchived: z.boolean().default(false),
  })
  .strict()
  .default({ includeArchived: false });

export const createProjectInputSchema = z
  .object({
    title: nonEmptyTextSchema,
    type: projectTypeSchema.default('chat'),
    language: nonEmptyTextSchema.default('ru'),
    nsfw: z.boolean().default(false),
    tags: z.array(z.string().trim().min(1)).default([]),
    providerId: entityIdSchema.nullable().optional(),
    chatModelId: entityIdSchema.nullable().optional(),
    embeddingModelId: entityIdSchema.nullable().optional(),
    settings: jsonValueSchema.optional(),
  })
  .strict();

export const chatProjectSettingsSchema = z
  .object({
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(true),
  })
  .strict();

export const createChatProjectInputSchema = z
  .object({
    title: nonEmptyTextSchema,
    language: z.literal('ru').default('ru'),
    nsfw: z.boolean().default(false),
    tags: z.array(z.string().trim().min(1)).default([]),
    providerId: entityIdSchema.nullable().optional(),
    chatModelId: entityIdSchema.nullable().optional(),
    embeddingModelId: entityIdSchema.nullable().optional(),
    settings: chatProjectSettingsSchema.default({ filesEnabled: true, memoryEnabled: true }),
  })
  .strict();

export const createStoryProjectInputSchema = z
  .object({
    title: nonEmptyTextSchema,
    language: z.literal('ru').default('ru'),
    nsfw: z.boolean().default(false),
    tags: z.array(z.string().trim().min(1)).default([]),
    providerId: entityIdSchema.nullable().optional(),
    chatModelId: entityIdSchema.nullable().optional(),
    embeddingModelId: entityIdSchema.nullable().optional(),
  })
  .strict();

export const selectStoryTemplateInputSchema = z
  .object({
    projectId: entityIdSchema,
    templateId: storyTemplateIdSchema,
  })
  .strict();

export const updateStoryDraftInputSchema = z
  .object({
    projectId: entityIdSchema,
    draftMarkdown: z.string().max(200000),
    // Ф8: опциональный opt-in доверенного режима соавтора — задаётся симпл-стартом мастера
    // (единственный подходящий канал ранней фазы драфтинга, отдельный канал не заводим).
    // Отсутствие поля НЕ трогает текущее значение copilotTrustMode проекта.
    copilotTrustMode: z.boolean().optional(),
  })
  .strict();

export const updateStoryParametersInputSchema = z
  .object({
    projectId: entityIdSchema,
    parameters: storyParametersInputSchema,
  })
  .strict();

export const updateStoryCanvasLayoutInputSchema = z
  .object({
    projectId: entityIdSchema,
    canvasLayout: storyCanvasLayoutInputSchema,
  })
  .strict();

export const projectAiChatSettingsDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    chatKey: projectAiChatKeySchema,
    providerId: entityIdSchema.nullable(),
    chatModelId: entityIdSchema.nullable(),
    temperature: z.number().min(0).max(2),
    topP: z.number().min(0.01).max(1),
    settings: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const getProjectAiChatSettingsInputSchema = z
  .object({
    projectId: entityIdSchema,
    chatKey: projectAiChatKeySchema,
  })
  .strict();

export const updateProjectAiChatSettingsInputSchema = z
  .object({
    projectId: entityIdSchema,
    chatKey: projectAiChatKeySchema,
    providerId: entityIdSchema.nullable(),
    chatModelId: entityIdSchema.nullable(),
    temperature: z.number().min(0).max(2),
    topP: z.number().min(0.01).max(1),
    settings: jsonValueSchema.default({}),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.providerId !== null || input.chatModelId === null) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'Chat model must be empty when provider is empty.',
      path: ['chatModelId'],
    });
  });

export const listProjectAiChatSettingsInputSchema = z
  .object({ projectId: entityIdSchema })
  .strict();

export const deleteProjectAiChatSettingsInputSchema = z
  .object({ projectId: entityIdSchema, chatKey: projectAiChatKeySchema })
  .strict();

export const updateProjectDetailsInputSchema = z
  .object({
    id: entityIdSchema,
    title: nonEmptyTextSchema.optional(),
    nsfw: z.boolean().optional(),
    status: projectStatusSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.title !== undefined || input.nsfw !== undefined || input.status !== undefined) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one project field must be updated.',
      path: [],
    });
  });

export const sessionDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    title: nonEmptyTextSchema,
    status: projectStatusSchema,
    settings: jsonValueSchema,
    // Хребет времени (Ф0): позиция сцены в проектной хронологии (null = в процессе) + in-world метка.
    storyTimeOrdinal: z.number().int().nullable().default(null),
    storyTimeLabel: z.string().nullable().default(null),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
    lastMessageAt: nullableIsoTimestampSchema,
  })
  .strict();

export const createChatProjectResultSchema = z
  .object({
    project: projectDtoSchema,
    defaultSession: sessionDtoSchema,
  })
  .strict();

export const createStoryProjectResultSchema = z
  .object({
    project: projectDtoSchema,
  })
  .strict();

export const projectPromptConfigurationSchema = z
  .object({
    systemPrompt: z.string().max(30000).default(''),
  })
  .strict();

// Story Hub layer extraction (персонажи/локации/группы/канон/линии) кладёт в системный промпт
// сессии весь черновик истории целиком — а он разрешён до 200000 символов (см. draftMarkdown
// выше) плюс инструкции и текст первого прохода. Прежний кап в 30000 рубил `sessions:update`
// для длинных черновиков ещё до обращения к модели. `sessions:create` (jsonValueSchema) и путь
// чтения промпта длину не ограничивают, так что кап здесь держим согласованным с черновиком.
export const sessionPromptConfigurationSchema = z
  .object({
    systemPrompt: z.string().max(262144).default(''),
  })
  .strict();

export const sessionModelConfigurationSchema = z
  .object({
    chatModelId: entityIdSchema.nullable(),
  })
  .strict();

export const sessionSettingsUpdateSchema = z
  .object({
    prompts: sessionPromptConfigurationSchema.optional(),
    model: sessionModelConfigurationSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.prompts !== undefined || input.model !== undefined) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one session settings branch must be updated.',
      path: [],
    });
  });

export const projectMemoryConfigurationSchema = z
  .object({
    enabled: z.boolean().default(true),
    scopes: z.array(memoryScopeSchema).max(4).default(['user', 'project', 'session', 'file']),
    types: z
      .array(memoryTypeSchema)
      .max(6)
      .default(['fact', 'preference', 'rule', 'note', 'project-state', 'session-state']),
    selectedMemoryIds: z.array(entityIdSchema).max(500).default([]),
  })
  .strict();

export const projectConfigurationDtoSchema = z
  .object({
    projectId: entityIdSchema,
    providerId: entityIdSchema.nullable(),
    chatModelId: entityIdSchema.nullable(),
    embeddingModelId: entityIdSchema.nullable(),
    rerankerModelId: entityIdSchema.nullable().default(null),
    prompts: projectPromptConfigurationSchema.default({ systemPrompt: '' }),
    memory: projectMemoryConfigurationSchema.default({
      enabled: true,
      scopes: ['user', 'project', 'session', 'file'],
      types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
      selectedMemoryIds: [],
    }),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.providerId !== null) {
      return;
    }

    if (input.chatModelId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Chat model must be empty when provider is empty.',
        path: ['chatModelId'],
      });
    }

    if (input.embeddingModelId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Embedding model must be empty when provider is empty.',
        path: ['embeddingModelId'],
      });
    }

    if (input.rerankerModelId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Reranker model must be empty when provider is empty.',
        path: ['rerankerModelId'],
      });
    }
  });

export const createSessionInputSchema = z
  .object({
    projectId: entityIdSchema,
    title: nonEmptyTextSchema,
    settings: jsonValueSchema.optional(),
  })
  .strict();

export const createStorySceneInputSchema = z
  .object({
    projectId: entityIdSchema,
    title: nonEmptyTextSchema.default('Сцена'),
    preparation: storySceneDraftPreparationInputSchema.optional(),
  })
  .strict();

export const updateStoryScenePreparationInputSchema = z
  .object({
    sessionId: entityIdSchema,
    preparation: storySceneDraftPreparationInputSchema,
  })
  .strict();

export const draftStorySceneInitialGoalsInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    location: z.string().trim().max(500).default(''),
    openingSituation: z.string().trim().max(5000).default(''),
    characters: z
      .array(
        z
          .object({
            entityId: entityIdSchema,
            label: z.string().trim().min(1).max(240),
            summary: z.string().trim().max(2000).default(''),
          })
          .strict(),
      )
      .max(12)
      .default([]),
  })
  .strict();

export const draftStorySceneInitialGoalsResultSchema = z
  .object({
    goalsByEntityId: z.record(z.string(), z.array(z.string().trim().min(1).max(240)).max(3)),
  })
  .strict();

export const storyLiveSceneStateDtoSchema = z
  .object({
    snapshotId: entityIdSchema.nullable(),
    // Текущая (живая) локация сцены — её меняет «сменить локацию» в пульте сцены.
    location: z.string(),
    // In-world метка времени суток (timeBlock из 9a-экстракта): пульт сцены показывает её как
    // «мировое время». null, пока экстракт не выставил время (или снапшота ещё нет).
    timeBlock: z.string().nullable(),
    // Текущий состав «в кадре» (entityId), которым управляет тумблер присутствия в пульте сцены.
    present: z.array(z.string()),
    // Скрытое присутствие (подслушивание): подмножество present, которым управляет тумблер
    // «Скрыт (подслушивает)» в пульте сцены.
    concealedPresent: z.array(z.string()),
    positions: z.array(storyScenePositionSchema),
    conditions: z.record(z.string(), z.array(storySceneConditionSchema)),
    goals: z.record(z.string(), z.array(storySceneGoalSchema)),
    // Приватное окно восприятия по владельцу (entityId → записи): чтение для пульта сцены.
    perceptionLog: z.record(z.string(), z.array(storyScenePerceptionLogEntrySchema)),
    // Журнал авторских структурных правок сцены (добавление персонажа / смена локации), turn-stamped.
    sceneChanges: z.array(storySceneChangeEntrySchema),
    // Все сущности проекта с видом (kindId) — пульт фильтрует персонажей/локации для добавления.
    entities: z.array(
      z.object({ entityId: entityIdSchema, label: z.string(), kindId: z.string() }).strict(),
    ),
  })
  .strict();

export const getStoryLiveSceneStateInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const applyStoryGmStateEditInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    // Ручная замена состава «в кадре» целиком (пульт сцены: тумблер присутствия).
    present: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    // Ручная замена набора скрытых («подслушивают») целиком (пульт сцены: тумблер скрытости).
    concealedPresent: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
    positions: z.array(storyScenePositionSchema).max(24).optional(),
    conditionDeltas: z.array(storySceneConditionDeltaSchema).max(32).optional(),
    goalDeltas: z.array(storySceneGoalDeltaSchema).max(32).optional(),
    // Ручная замена окна восприятия по владельцу (пульт сцены: edit/delete/pin записей).
    perceptionReplace: z
      .record(z.string(), z.array(storyScenePerceptionLogEntrySchema).max(MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES))
      .optional(),
  })
  .strict();

export const changeStorySceneLocationInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    location: z.string().trim().min(1).max(500),
  })
  .strict();

export const addStorySceneCharacterInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    entityId: entityIdSchema,
  })
  .strict();

// Добавление персонажа меняет ДВА источника правды: живое состояние сцены (present/beats) и КАСТ
// сессии (sceneSetup.actors). Возвращаем оба, чтобы пульт обновил и live-кэш, и сессию — иначе
// новый актёр не появляется в списке управляемых персонажей (samplingNpcs живёт из сессии).
export const addStorySceneCharacterResultSchema = z
  .object({
    live: storyLiveSceneStateDtoSchema,
    session: sessionDtoSchema,
  })
  .strict();

// Сводка durable-вклада сцены ключуется стабильным sessionId (source_session_id ревизий);
// title — только display (текущий заголовок сессии): заголовки неуникальны (дефолт «Сцена») и
// переименовываются, откат по ним промахивался и задевал одноимённые сцены.
export const storySceneRevisionSummaryDtoSchema = z
  .object({
    sessionId: entityIdSchema,
    title: z.string(),
    revisionCount: z.number().int().nonnegative(),
    lastAppliedAt: z.string(),
  })
  .strict();

export const listStorySceneRevisionsInputSchema = z
  .object({
    projectId: entityIdSchema,
  })
  .strict();

export const listStorySceneRevisionsResultSchema = z
  .object({
    scenes: z.array(storySceneRevisionSummaryDtoSchema),
  })
  .strict();

export const revertStorySceneInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const revertStorySceneResultSchema = z
  .object({
    removedRevisions: z.number().int().nonnegative(),
    archivedEntities: z.number().int().nonnegative(),
    archivedRelations: z.number().int().nonnegative(),
    deletedSubjectiveStates: z.number().int().nonnegative(),
    restoredTargets: z.number().int().nonnegative(),
    skippedDiverged: z.number().int().nonnegative(),
  })
  .strict();

export const updateStoryScenePlayerRoleInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    playerRoleMode: storyScenePlayerRoleModeSchema,
    playerRoleEntityId: entityIdSchema.nullable().default(null),
    playerRoleLabel: z.string().trim().min(1).max(240),
    playerRoleInstructions: z.string().trim().max(2000).default(''),
  })
  .strict();

export const updateStorySceneDirectionInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    tempo: storySceneTempoSchema,
    toneTags: z.array(z.string().trim().max(60)).max(12).default([]),
    notes: z.string().trim().max(2000).default(''),
    maxReactors: z
      .number()
      .int()
      .min(STORY_SCENE_MAX_REACTORS_MIN)
      .max(STORY_SCENE_MAX_REACTORS_MAX)
      .default(STORY_SCENE_MAX_REACTORS_DEFAULT),
  })
  .strict();

export const updateStorySceneActorTuningInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    entityId: entityIdSchema,
    initiative: storyInitiativeScaleSchema,
    voice: storyVoiceScaleSchema,
  })
  .strict();

export const confirmStoryScenePreparationInputSchema = z
  .object({
    sessionId: entityIdSchema,
  })
  .strict();

export const storySceneCompletionScopeInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const completeStorySceneResultSchema = z
  .object({
    session: sessionDtoSchema,
    review: storyCompletionReviewPacketSchema,
  })
  .strict();

// Посекционный сбор завершения (00plans/story-completion-gathering-plan.md).
export const storyCompletionGatheringResultSchema = z
  .object({
    session: sessionDtoSchema,
    gathering: storyCompletionGatheringSchema,
  })
  .strict();

export const runStoryCompletionSectionInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    section: storyCompletionGatheringSectionIdSchema,
  })
  .strict();

export const listStoryCodexEntitiesInputSchema = z
  .object({
    projectId: entityIdSchema,
    kindId: storyEntityKindIdSchema.optional(),
    includeArchived: z.boolean().default(false),
  })
  .strict();

export const createStoryCodexEntityInputSchema = z
  .object({
    projectId: entityIdSchema,
    kindId: storyEntityKindIdSchema,
    label: nonEmptyTextSchema.max(300),
    summary: z.string().trim().max(5000).default(''),
    attributes: jsonValueSchema.default({}),
    attributeVisibility: storyAttributeVisibilityMapSchema.default({}),
  })
  .strict();

export const updateStoryCodexEntityInputSchema = z
  .object({
    projectId: entityIdSchema,
    id: entityIdSchema,
    label: nonEmptyTextSchema.max(300).optional(),
    summary: z.string().trim().max(5000).optional(),
    status: storyWritableEntityStatusSchema.optional(),
    attributes: jsonValueSchema.optional(),
    attributeVisibility: storyAttributeVisibilityMapSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (
      input.label !== undefined ||
      input.summary !== undefined ||
      input.status !== undefined ||
      input.attributes !== undefined ||
      input.attributeVisibility !== undefined
    ) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one story entity field must be updated.',
      path: [],
    });
  });

// Соавтор Ф4: тред = sessions с settings_json.kind='copilot-thread'; предложения — отдельная
// таблица. `payload` валидируется по `jsonValueSchema` на границе транспорта — сервис проверяет
// доменное соответствие payload↔kind строго (copilotProposalPayloadSchema, discriminated union).
export const createCopilotThreadInputSchema = z
  .object({
    projectId: entityIdSchema,
    title: nonEmptyTextSchema.max(300).optional(),
    scope: copilotThreadScopeInputSchema.optional(),
  })
  .strict();

export const listCopilotThreadsInputSchema = z
  .object({
    projectId: entityIdSchema,
  })
  .strict();

export const closeCopilotThreadInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema,
  })
  .strict();

// Удаление треда соавтора (в отличие от closeThread = архивация): сносит сессию треда целиком —
// сообщения и предложения уходят каскадом (FK ON DELETE CASCADE). Применённые к миру изменения
// НЕ откатываются (они уже в кодексе/черновике — тред лишь их породил).
export const deleteCopilotThreadInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema,
  })
  .strict();

export const deleteCopilotThreadResultSchema = z
  .object({
    deleted: z.boolean(),
  })
  .strict();

// Снос пикера проектов соавтора на /library* (жёсткий фидбек пользователя): вместо выбора проекта
// панель лениво резолвит СКРЫТЫЙ служебный проект-контейнер (settings_json.systemRole ===
// COPILOT_LIBRARY_SYSTEM_ROLE, см. @shared/story-copilot.ts) через этот канал — без payload, как и
// другие идемпотентные get-or-create каналы уровня приложения.
export const ensureCopilotLibraryScopeResultSchema = z
  .object({
    projectId: entityIdSchema,
  })
  .strict();

export const createCopilotProposalInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema,
    kind: copilotProposalKindSchema,
    payload: jsonValueSchema,
    provenance: jsonValueSchema.optional(),
  })
  .strict();

export const listCopilotProposalsInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema.optional(),
    status: copilotProposalStatusSchema.optional(),
  })
  .strict();

export const applyCopilotProposalInputSchema = z
  .object({
    projectId: entityIdSchema,
    proposalId: entityIdSchema,
    // Направление «Принять заполняет форму» для scene.patch (2026-07-08): когда правка сцены
    // предложена в контексте ОТКРЫТОЙ формы этой сцены, клиент шлёт fillForm=true — сервер
    // помечает предложение принятым, но НЕ пишет правку в сцену (как no-op у attribute-template.
    // create). Правку применяет открытая форма в локальный черновик, а в БД она попадает лишь по
    // «Сохранить». Без флага (сцена не открыта / батч) — прежнее поведение: apply пишет в БД.
    fillForm: z.boolean().optional(),
  })
  .strict();

export const rejectCopilotProposalInputSchema = z
  .object({
    projectId: entityIdSchema,
    proposalId: entityIdSchema,
  })
  .strict();

export const applyCopilotProposalOutputSchema = z
  .object({
    proposal: copilotProposalDtoSchema,
    // entityId — id созданной/затронутой сущности; null, когда apply не создаёт сущность в БД
    // (attribute-template.create в направлении «Принять заполняет форму»: ручной apply — no-op,
    // черновик уходит в форму библиотеки, запись происходит по «Создать шаблон»).
    result: z.object({ entityId: entityIdSchema.nullable() }).strict(),
  })
  .strict();

export const listStoryProfileFieldsInputSchema = z
  .object({
    projectId: entityIdSchema,
    kindId: storyEntityKindIdSchema,
    includeDisabled: z.boolean().default(false),
  })
  .strict();

export const listStoryEntityPerspectivesInputSchema = z
  .object({
    projectId: entityIdSchema,
    entityId: entityIdSchema,
  })
  .strict();

export const revealStoryAttributeInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    holderEntityId: entityIdSchema,
    targetEntityId: entityIdSchema,
    attributeKey: z.string().trim().min(1).max(120),
    op: z.enum(['reveal', 'hide']),
    value: z.string().trim().max(2000).default(''),
  })
  .strict();

/**
 * Author-side seeding of one party's starting attitude toward another (living-world Ф3): the
 * durable L2 sentiment `holder→target` that the relation editor exposes per direction. An empty
 * summary clears the authored baseline. `band` is the warmth dial (−3 hostile … +3 warm).
 */
export const authorRelationPerspectiveInputSchema = z
  .object({
    projectId: entityIdSchema,
    holderEntityId: entityIdSchema,
    targetEntityId: entityIdSchema,
    summary: z.string().trim().max(2000),
    band: z.number().int().min(-3).max(3).nullable().default(null),
  })
  .strict()
  .refine((input) => input.holderEntityId !== input.targetEntityId, {
    message: 'Стороны перспективы должны различаться.',
    path: ['targetEntityId'],
  });

/**
 * Ф6: author-side T3 belief from the character-assistant — what this character (holder) believes
 * about another (target), optionally pinned to a target attribute (`aboutAttribute`) so the
 * perspectives panel can verdict it vs the truth. Content is independent of truth (may be false).
 * Persisted as a durable `kind=belief` subjective row; an empty summary clears it. No active scene
 * session needed — the service anchors provenance to the project's authoring session.
 */
export const authorCharacterBeliefInputSchema = z
  .object({
    projectId: entityIdSchema,
    holderEntityId: entityIdSchema,
    targetEntityId: entityIdSchema,
    aboutAttribute: z.string().trim().max(120).nullable().default(null),
    summary: z.string().trim().max(2000),
    confidence: z.number().min(0).max(1).default(0.6),
  })
  .strict()
  .refine((input) => input.holderEntityId !== input.targetEntityId, {
    message: 'Стороны убеждения должны различаться.',
    path: ['targetEntityId'],
  });

/**
 * By-id CRUD for the wiki "perspective" card editor (subjective states panel): unlike
 * authorRelationPerspective/authorCharacterBelief above (which upsert by a reconstructed authoring
 * identity — holder+target+kind+stateKey), these two address ANY durable row surfaced by
 * listEntityPerspectives — including phantoms and extractor-written rows whose stateKey is
 * arbitrary — by its primary key. Empty summary is rejected here (unlike the author* channels'
 * empty-clears semantics): the dedicated delete channel is the only way to remove a row from this
 * editor, so an accidental blank save can't silently wipe it.
 */
export const updateStoryEntityPerspectiveInputSchema = z
  .object({
    projectId: entityIdSchema,
    stateId: entityIdSchema,
    summary: z.string().trim().min(1).max(2000),
    confidence: z.number().min(0).max(1).optional(),
    band: z.number().int().min(-3).max(3).nullable().optional(),
  })
  .strict();

export const deleteStoryEntityPerspectiveInputSchema = z
  .object({
    projectId: entityIdSchema,
    stateId: entityIdSchema,
  })
  .strict();

export const createStoryProfileFieldInputSchema = storyProfileFieldCreateSchema
  .extend({
    projectId: entityIdSchema,
  })
  .strict();

export const updateStoryProfileFieldInputSchema = storyProfileFieldPatchSchema
  .extend({
    projectId: entityIdSchema,
    fieldId: entityIdSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    const hasUpdate =
      input.label !== undefined ||
      input.description !== undefined ||
      input.fieldType !== undefined ||
      input.valueFormat !== undefined ||
      input.isEnabled !== undefined ||
      input.isRequired !== undefined ||
      input.includeInContext !== undefined ||
      input.genderScope !== undefined ||
      input.defaultVisibility !== undefined ||
      input.sortOrder !== undefined ||
      input.promptHint !== undefined ||
      input.settings !== undefined;

    if (hasUpdate) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one story profile field must be updated.',
      path: [],
    });
  });

export const listStoryAttributeLibraryInputSchema = z
  .object({
    kindId: storyEntityKindIdSchema.optional(),
    includeNsfw: z.boolean().default(false),
  })
  .strict();

export const createStoryAttributeLibraryTemplateInputSchema = storyAttributeLibraryCreateSchema;

export const updateStoryAttributeLibraryTemplateInputSchema = storyAttributeLibraryPatchSchema
  .extend({
    id: entityIdSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    const hasUpdate =
      input.label !== undefined ||
      input.description !== undefined ||
      input.fieldType !== undefined ||
      input.valueFormat !== undefined ||
      input.genderScope !== undefined ||
      input.defaultVisibility !== undefined ||
      input.includeInContext !== undefined ||
      input.isRequired !== undefined ||
      input.isNsfw !== undefined ||
      input.promptHint !== undefined ||
      input.settings !== undefined ||
      input.sortOrder !== undefined;

    if (hasUpdate) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one attribute library field must be updated.',
      path: [],
    });
  });

export const deleteStoryAttributeLibraryTemplateInputSchema = z
  .object({
    id: entityIdSchema,
  })
  .strict();

/**
 * Stateless one-shot assistant for the global attribute library. The library has no project, so it
 * cannot reuse the project-scoped chat runtime (sessions/messages belong to a project). Instead the
 * renderer builds the full transcript (system prompt + turns) and main runs a single completion
 * against the app-wide default chat model. Nothing is persisted.
 */
export const storyAttributeLibraryAssistMessageSchema = z
  .object({
    role: z.enum(['system', 'user', 'assistant']),
    content: z.string().max(20000),
  })
  .strict();

export const storyAttributeLibraryAssistInputSchema = z
  .object({
    messages: z.array(storyAttributeLibraryAssistMessageSchema).min(1).max(60),
  })
  .strict();

export const storyAttributeLibraryAssistResultSchema = z
  .object({
    content: z.string(),
  })
  .strict();

export const archiveStoryCodexRecordInputSchema = z
  .object({
    projectId: entityIdSchema,
    id: entityIdSchema,
  })
  .strict();

const storyCodexEventEntityLinkInputSchema = z
  .object({
    entityId: entityIdSchema,
    role: nonEmptyTextSchema.max(120),
  })
  .strict();

export const listStoryCodexEventsInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
    includeArchived: z.boolean().default(false),
  })
  .strict();

export const createStoryCodexEventInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
    sceneKey: z.string().trim().max(500).nullable().optional(),
    storyTime: z.string().trim().max(500).nullable().optional(),
    status: storyWritableEventStatusSchema.default('canon'),
    summary: nonEmptyTextSchema.max(5000),
    sourceMessageId: entityIdSchema.nullable().optional(),
    attributes: jsonValueSchema.default({}),
    // Кто знает о событии (0049). Дефолт мирознаемо: ручное создание автором — осознанный акт,
    // скоуп по свидетелям ставит только автоматический путь завершения сцены.
    reachJson: storyReachSchema.default({ all: true, holders: [] }),
    entityLinks: z.array(storyCodexEventEntityLinkInputSchema).max(200).default([]),
  })
  .strict();

export const updateStoryCodexEventInputSchema = z
  .object({
    projectId: entityIdSchema,
    id: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
    sceneKey: z.string().trim().max(500).nullable().optional(),
    storyTime: z.string().trim().max(500).nullable().optional(),
    status: storyWritableEventStatusSchema.optional(),
    summary: nonEmptyTextSchema.max(5000).optional(),
    sourceMessageId: entityIdSchema.nullable().optional(),
    attributes: jsonValueSchema.optional(),
    // undefined → reach события не трогаем (правка текста не расширяет охват знания, 0049).
    reachJson: storyReachSchema.optional(),
    entityLinks: z.array(storyCodexEventEntityLinkInputSchema).max(200).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (
      input.sessionId !== undefined ||
      input.sceneKey !== undefined ||
      input.storyTime !== undefined ||
      input.status !== undefined ||
      input.summary !== undefined ||
      input.sourceMessageId !== undefined ||
      input.attributes !== undefined ||
      input.reachJson !== undefined ||
      input.entityLinks !== undefined
    ) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one story event field must be updated.',
      path: [],
    });
  });

export const listStoryCodexRelationsInputSchema = z
  .object({
    projectId: entityIdSchema,
    includeArchived: z.boolean().default(false),
  })
  .strict();

export const listStoryRelationHistoryInputSchema = z
  .object({
    projectId: entityIdSchema,
    relationId: entityIdSchema,
  })
  .strict();

export const listStoryAttributeHistoryInputSchema = z
  .object({
    projectId: entityIdSchema,
    entityId: entityIdSchema,
  })
  .strict();

export const createStoryCodexRelationInputSchema = z
  .object({
    projectId: entityIdSchema,
    sourceEntityId: entityIdSchema,
    targetEntityId: entityIdSchema,
    relationType: nonEmptyTextSchema.max(160),
    reachJson: storyReachSchema.default({ all: true, holders: [] }),
    attributes: jsonValueSchema.default({}),
  })
  .strict();

export const updateStoryCodexRelationInputSchema = z
  .object({
    projectId: entityIdSchema,
    id: entityIdSchema,
    relationType: nonEmptyTextSchema.max(160).optional(),
    reachJson: storyReachSchema.optional(),
    status: storyWritableRelationStatusSchema.optional(),
    attributes: jsonValueSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (
      input.relationType !== undefined ||
      input.reachJson !== undefined ||
      input.status !== undefined ||
      input.attributes !== undefined
    ) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one story relation field must be updated.',
      path: [],
    });
  });

export const updateSessionInputSchema = z
  .object({
    id: entityIdSchema,
    settings: sessionSettingsUpdateSchema.optional(),
    title: nonEmptyTextSchema.optional(),
    status: projectStatusSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.title !== undefined || input.status !== undefined || input.settings !== undefined) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one session field must be updated.',
      path: [],
    });
  });

export const messageDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    orderIndex: z.number().int().nonnegative(),
    role: messageRoleSchema,
    status: messageStatusSchema,
    content: z.string(),
    metadata: jsonValueSchema,
    tokenCount: z.number().int().nonnegative().nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const chatStreamEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('started'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      userMessage: messageDtoSchema,
      assistantMessage: messageDtoSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('delta'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      assistantMessageId: entityIdSchema,
      delta: z.string(),
      content: z.string(),
    })
    .strict(),
  z
    .object({
      type: z.literal('completed'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      assistantMessage: messageDtoSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('failed'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      assistantMessageId: entityIdSchema.nullable(),
      error: userFacingErrorSchema,
    })
    .strict(),
]);
export const storyStreamEventSchema = chatStreamEventSchema;

// Ф5: ход соавтора (диспетчер + типовая операция) — своя дискриминированная схема стрима, а не
// alias на chatStreamEventSchema: у соавтора нет пословной дельты генерации (диспетчер/операция
// отвечают целиком одним JSON), зато есть промежуточные progress-шаги (recall/dispatcher/operation)
// и завершение несёт proposalIds принятых к рассмотрению предложений.
export const copilotStreamEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('started'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      userMessage: messageDtoSchema,
      assistantMessage: messageDtoSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('progress'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      assistantMessageId: entityIdSchema,
      step: z.enum(['recall', 'dispatcher', 'operation']),
      label: nonEmptyTextSchema.max(300),
    })
    .strict(),
  z
    .object({
      type: z.literal('completed'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      assistantMessage: messageDtoSchema,
      // Ф7a: до 30 (не 10) — мульти-proposal операции (draft.extract до 12 сущностей + 1 главный,
      // beliefs.extract до 15 убеждений + 1 главный) могут превысить прежний кап в 10.
      proposalIds: z.array(entityIdSchema).max(30),
    })
    .strict(),
  z
    .object({
      type: z.literal('failed'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      assistantMessageId: entityIdSchema.nullable(),
      error: userFacingErrorSchema,
    })
    .strict(),
]);
export type CopilotStreamEvent = z.output<typeof copilotStreamEventSchema>;

// Ф5: вход/выход хода соавтора — content ограничен так же, как ход сцены (nonEmptyTextSchema с
// капом 8000, ниже общего лимита сообщения чата — реплика треду короче).
export const sendCopilotTurnInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema,
    content: z.string().trim().min(1).max(8000),
  })
  .strict();

export const sendCopilotTurnResultSchema = z
  .object({
    runId: entityIdSchema,
    userMessage: messageDtoSchema,
    assistantMessage: messageDtoSchema,
    // Ф7a: см. кап 30 в copilotStreamEventSchema completed выше — та же причина.
    proposalIds: z.array(entityIdSchema).max(30),
  })
  .strict();

// Остановка выполняющегося хода соавтора: реестр in-flight-ходов (по одному AbortController на
// тред) обрывает активный ход — модель прекращает генерацию, ход помечается остановленным. Зеркалит
// storyRuntime:cancelTurn. cancelled=false, если обрывать было нечего (ход уже завершился).
export const cancelCopilotTurnInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema,
  })
  .strict();

export const cancelCopilotTurnResultSchema = z
  .object({
    cancelled: z.boolean(),
  })
  .strict();

// Ручной ретрай хода соавтора: перегенерация последнего хода НА МЕСТЕ. Переиспользует исходное
// сообщение автора (предшествующее assistant-сообщению), сбрасывает assistant-сообщение и его
// НЕпринятые предложения, гоняет пайплайн заново. Стриминговый канал (тот же поток событий, что и
// sendTurn); выход — тот же sendCopilotTurnResultSchema.
export const regenerateCopilotTurnInputSchema = z
  .object({
    projectId: entityIdSchema,
    threadSessionId: entityIdSchema,
    assistantMessageId: entityIdSchema,
  })
  .strict();

export const appendMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    role: messageRoleSchema,
    content: nonEmptyTextSchema,
    status: messageStatusSchema.optional(),
    metadata: jsonValueSchema.optional(),
  })
  .strict();

export const updateMessageInputSchema = z
  .object({
    id: entityIdSchema,
    sessionId: entityIdSchema,
    content: z.string().trim().min(1),
  })
  .strict();

export const deleteMessageInputSchema = z
  .object({
    id: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const deleteMessagesAfterInputSchema = z
  .object({
    messageId: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const deleteMessageResultSchema = z
  .object({
    id: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const deleteMessagesAfterResultSchema = z
  .object({
    sessionId: entityIdSchema,
    deletedCount: z.number().int().nonnegative(),
  })
  .strict();

export const listRecentMessagesInputSchema = z
  .object({
    sessionId: entityIdSchema,
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

export const listMessagesPageInputSchema = z
  .object({
    sessionId: entityIdSchema,
    beforeOrderIndex: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

export const getMessagesAroundInputSchema = z
  .object({
    messageId: entityIdSchema,
    beforeLimit: z.number().int().min(0).max(80).default(40),
    afterLimit: z.number().int().min(0).max(80).default(20),
  })
  .strict();

export const searchMessagesInputSchema = z
  .object({
    query: z.string().trim().min(2).max(200),
    projectId: entityIdSchema.optional(),
    sessionId: entityIdSchema.optional(),
    role: messageRoleSchema.optional(),
    limit: z.number().int().min(1).max(50).default(20),
    contextLimit: z.number().int().min(0).max(5).default(2),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.projectId || input.sessionId) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'Search requires projectId or sessionId.',
      path: ['projectId'],
    });
  });

export const messagePageInfoDtoSchema = z
  .object({
    oldestOrderIndex: z.number().int().nonnegative().nullable(),
    newestOrderIndex: z.number().int().nonnegative().nullable(),
    hasMoreBefore: z.boolean(),
    hasMoreAfter: z.boolean(),
    targetMessageId: entityIdSchema.nullable().optional(),
  })
  .strict();

export const messagePageDtoSchema = z
  .object({
    messages: z.array(messageDtoSchema),
    pageInfo: messagePageInfoDtoSchema,
  })
  .strict();

export const messageSearchResultDtoSchema = z
  .object({
    message: messageDtoSchema,
    rank: z.number(),
    snippet: z.string(),
    contextBefore: z.array(messageDtoSchema),
    contextAfter: z.array(messageDtoSchema),
  })
  .strict();

export const chatMessageTraceNodeKindSchema = z.enum([
  'userInput',
  'modelSelection',
  'memoryRetrieval',
  'fileRetrieval',
  'contextAssembly',
  'providerRequest',
  'providerResponse',
  'providerError',
  'memoryExtraction',
  'storyRetrieval',
  'storyPlanner',
  'storyNpcAgent',
  'storyWriter',
  'storySceneExtraction',
  'storyPsycheExtraction',
  'copilotDispatcher',
  'copilotOperationStage',
]);

export const chatMessageTraceNodeStatusSchema = z.enum(['pending', 'success', 'skipped', 'error']);

const chatMessageTraceNodeSchema = z
  .object({
    id: entityIdSchema,
    kind: chatMessageTraceNodeKindSchema,
    title: nonEmptyTextSchema,
    status: chatMessageTraceNodeStatusSchema,
    details: jsonValueSchema,
    payload: jsonValueSchema.optional(),
  })
  .strict();

const chatMessageTraceEdgeSchema = z
  .object({
    from: entityIdSchema,
    to: entityIdSchema,
  })
  .strict();

export const chatMessageTraceGraphSchema = z
  .object({
    version: z.literal(1),
    runId: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    assistantMessageId: entityIdSchema,
    createdAt: isoTimestampSchema,
    nodes: z.array(chatMessageTraceNodeSchema),
    edges: z.array(chatMessageTraceEdgeSchema),
  })
  .strict();

export const getChatMessageTraceInputSchema = z
  .object({
    assistantMessageId: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const chatMessageTraceDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    assistantMessageId: entityIdSchema,
    runId: entityIdSchema,
    createdAt: isoTimestampSchema,
    graph: chatMessageTraceGraphSchema,
  })
  .strict();

export const sendChatMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    content: nonEmptyTextSchema,
    contextMode: chatRuntimeContextModeSchema.optional(),
    referencedFileIds: z.array(entityIdSchema).max(20).optional(),
    runtimeSettings: runtimeChatSettingsInputSchema.optional(),
  })
  .strict();

export const sendStoryTurnInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    content: nonEmptyTextSchema,
    selectedChoiceId: entityIdSchema.optional(),
  })
  .strict();

// B4/А1 (автономия): ambient-ход без реплики игрока — сцена движется сама. НЕТ обязательного
// `content` (в отличие от sendTurn); опциональный `oocDirective` — режиссёрский нудж на ход.
export const advanceStorySceneInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    oocDirective: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

export const storyChoiceDtoSchema = z
  .object({
    id: entityIdSchema,
    label: nonEmptyTextSchema,
    actionText: nonEmptyTextSchema,
    tags: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
    risk: z.string().trim().max(240).nullable().default(null),
    tone: z.string().trim().max(160).nullable().default(null),
    mechanicHooks: jsonValueSchema.default({}),
    rationale: z.string().trim().max(1200).nullable().default(null),
    createdAt: isoTimestampSchema,
  })
  .strict();

export const generateStoryChoicesInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    assistantMessageId: entityIdSchema,
  })
  .strict();

export const generateStoryChoicesResultSchema = z
  .object({
    assistantMessage: messageDtoSchema,
    choices: z.array(storyChoiceDtoSchema).min(1).max(6),
  })
  .strict();

export const storySubjectiveStateDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    holderEntityId: entityIdSchema,
    targetEntityId: entityIdSchema.nullable(),
    kind: storySubjectiveKindSchema,
    stateKey: z.string().trim().min(1).max(160),
    value: storySubjectiveValueSchema,
    sourceMessageId: entityIdSchema.nullable(),
    source: storySubjectiveSourceSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const storySubjectiveProposalDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    holderEntityId: entityIdSchema,
    targetEntityId: entityIdSchema.nullable(),
    kind: storySubjectiveKindSchema,
    stateKey: z.string().trim().min(1).max(160),
    proposedValue: storySubjectiveValueSchema,
    sourceMessageId: entityIdSchema.nullable(),
    turnRunId: entityIdSchema.nullable(),
    userMessageId: entityIdSchema.nullable(),
    assistantMessageId: entityIdSchema.nullable(),
    source: storySubjectiveSourceSchema,
    rationale: z.string().trim().max(2_000),
    status: storySubjectiveProposalStatusSchema,
    createdAt: isoTimestampSchema,
    resolvedAt: isoTimestampSchema.nullable(),
    applyHint: z
      .object({
        effect: z.enum(['create', 'overwrite']),
      })
      .strict()
      .optional(),
  })
  .strict();

export const reviewStorySubjectiveProposalInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    proposalId: entityIdSchema,
  })
  .strict();

export const storySubjectiveProposalReviewResultSchema = z
  .object({
    assistantMessage: messageDtoSchema.nullable(),
    proposal: storySubjectiveProposalDtoSchema,
    state: storySubjectiveStateDtoSchema.nullable(),
  })
  .strict();

export const rollbackChatMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    targetUserMessageId: entityIdSchema,
    content: nonEmptyTextSchema,
    referencedFileIds: z.array(entityIdSchema).max(20).optional(),
  })
  .strict();

export const regenerateAssistantMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    assistantMessageId: entityIdSchema,
    instructions: z.string().trim().max(4000).optional(),
    referencedFileIds: z.array(entityIdSchema).max(20).optional(),
    runtimeSettings: runtimeChatSettingsInputSchema.optional(),
  })
  .strict();

export const contextSegmentSourceSchema = z.enum(['estimated', 'reserved', 'lastRun']);
export const tokenCountSourceSchema = z.enum(['exact', 'estimatedFallback', 'unavailable']);
export const contextAssemblySegmentIdSchema = z.enum([
  'systemPrompt',
  'projectSettings',
  'pinnedMemory',
  'relevantMemory',
  'summary',
  'fileContext',
  'storyCanon',
  'recentMessages',
  'transientInstruction',
]);

export const tokenizerProfileSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('estimated'),
    })
    .strict(),
  z
    .object({
      kind: z.literal('hf'),
      tokenizerId: nonEmptyTextSchema,
      revision: nonEmptyTextSchema.optional(),
      localOnly: z.boolean().default(true),
      trustRemoteCode: z.boolean().default(false),
      chatTemplate: z.enum(['auto', 'contentOnlyFallback']).default('auto'),
    })
    .strict(),
]);

export const tokenizerMetadataDtoSchema = z
  .object({
    id: nonEmptyTextSchema,
    family: nonEmptyTextSchema,
    version: z.union([z.number(), nonEmptyTextSchema]),
  })
  .strict();

export const providerModelRerankerSettingsInputSchema = z
  .object({
    endpoint: z.string().trim().url(),
    apiKey: z.string().trim().default(''),
    model: nonEmptyTextSchema,
  })
  .strict();

export const providerModelRerankerSettingsDtoSchema = z
  .object({
    endpoint: z.string().trim().url(),
    model: nonEmptyTextSchema,
    hasApiKey: z.boolean(),
  })
  .strict();

const contextSegmentRowSchema = z
  .object({
    id: nonEmptyTextSchema,
    label: nonEmptyTextSchema,
    tokenEstimate: z.number().int().nonnegative(),
    tokenCountBefore: z.number().int().nonnegative().optional(),
    tokenCountAfter: z.number().int().nonnegative().optional(),
    budget: z.number().int().nonnegative().nullable(),
    source: z.union([contextSegmentSourceSchema, tokenCountSourceSchema]),
    included: z.boolean().optional(),
  })
  .strict();

export const contextAssemblyDecisionDtoSchema = z
  .object({
    segmentId: contextAssemblySegmentIdSchema,
    action: z.enum(['include', 'trim', 'drop']),
    reason: nonEmptyTextSchema,
  })
  .strict();

export const contextAssemblySegmentDtoSchema = z
  .object({
    id: contextAssemblySegmentIdSchema,
    label: nonEmptyTextSchema,
    tokenCountBefore: z.number().int().nonnegative(),
    tokenCountAfter: z.number().int().nonnegative(),
    budget: z.number().int().nonnegative().nullable(),
    source: tokenCountSourceSchema,
    included: z.boolean(),
  })
  .strict();

export const chatContextAssemblyReportDtoSchema = z
  .object({
    version: z.literal(1),
    totalInputTokens: z.number().int().nonnegative(),
    inputBudget: z.number().int().nonnegative(),
    outputHeadroom: z.number().int().nonnegative(),
    contextWindow: z.number().int().positive(),
    source: tokenCountSourceSchema,
    tokenizerProfile: tokenizerProfileSchema,
    tokenizer: tokenizerMetadataDtoSchema,
    segments: z.array(contextAssemblySegmentDtoSchema),
    decisions: z.array(contextAssemblyDecisionDtoSchema),
  })
  .strict();

export const contextAssemblySummaryDtoSchema = z
  .object({
    totalInputTokens: z.number().int().nonnegative(),
    source: tokenCountSourceSchema,
    segments: z.array(contextSegmentRowSchema),
    decisions: z.array(contextAssemblyDecisionDtoSchema),
  })
  .strict();

export const chatContextStateSchema = z
  .object({
    model: z
      .object({
        id: entityIdSchema,
        displayName: nonEmptyTextSchema,
        providerModelId: nonEmptyTextSchema,
        source: z.enum(['session', 'project', 'app', 'runtime']),
        contextWindow: z.number().int().positive(),
      })
      .strict(),
    budget: z
      .object({
        contextWindow: z.number().int().positive(),
        contextWindowSource: z.enum(['model', 'fallback']),
        inputBudget: z.number().int().positive(),
        outputHeadroom: z.number().int().nonnegative(),
      })
      .strict(),
    usage: z
      .object({
        estimatedInputTokens: z.number().int().nonnegative(),
        ratio: z.number().min(0),
      })
      .strict(),
    tokenizer: z
      .object({
        source: tokenCountSourceSchema,
        profile: tokenizerProfileSchema,
        tokenizer: tokenizerMetadataDtoSchema,
      })
      .strict(),
    segments: z.array(contextSegmentRowSchema),
    preview: contextAssemblySummaryDtoSchema,
    lastRun: contextAssemblySummaryDtoSchema.nullable(),
  })
  .strict();

export const sendChatMessageResultSchema = z
  .object({
    runId: entityIdSchema,
    userMessage: messageDtoSchema,
    assistantMessage: messageDtoSchema,
  })
  .strict();

export const providerDtoSchema = z
  .object({
    id: entityIdSchema,
    name: nonEmptyTextSchema,
    kind: providerKindSchema,
    baseUrl: z.string().nullable(),
    enabled: z.boolean(),
    settings: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const providerModelDtoSchema = z
  .object({
    id: entityIdSchema,
    providerId: entityIdSchema,
    providerModelId: nonEmptyTextSchema,
    displayName: nonEmptyTextSchema,
    name: nonEmptyTextSchema,
    modelType: providerModelTypeSchema,
    contextWindow: z.number().int().positive().nullable(),
    supportsStreaming: z.boolean(),
    supportsVision: z.boolean(),
    supportsEmbeddings: z.boolean(),
    tokenizerProfile: tokenizerProfileSchema.default({ kind: 'estimated' }),
    rerankerSettings: providerModelRerankerSettingsDtoSchema.nullable().optional(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const listProviderModelsInputSchema = z
  .object({
    providerId: entityIdSchema,
  })
  .strict();

export const syncProviderModelsInputSchema = z
  .object({
    providerId: entityIdSchema,
  })
  .strict();

export const defaultModelSelectionSchema = z
  .object({
    providerId: entityIdSchema.nullable(),
    chatModelId: entityIdSchema.nullable(),
    embeddingModelId: entityIdSchema.nullable(),
    rerankerModelId: entityIdSchema.nullable().default(null),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.providerId !== null) {
      return;
    }

    if (input.chatModelId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Chat model must be empty when provider is empty.',
        path: ['chatModelId'],
      });
    }

    if (input.embeddingModelId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Embedding model must be empty when provider is empty.',
        path: ['embeddingModelId'],
      });
    }

    if (input.rerankerModelId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Reranker model must be empty when provider is empty.',
        path: ['rerankerModelId'],
      });
    }
  });

const providerModelSelectionTypeSchema = z.enum(['chat', 'embedding', 'reranker']);

const addProviderModelInputSchema = z
  .object({
    providerId: entityIdSchema,
    providerModelId: nonEmptyTextSchema,
    displayName: nonEmptyTextSchema,
    modelType: providerModelSelectionTypeSchema,
    tokenLimit: z.number().int().min(256).max(1000000).default(8096),
    tokenizerProfile: tokenizerProfileSchema.optional(),
    rerankerSettings: providerModelRerankerSettingsInputSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.modelType !== 'reranker') {
      return;
    }

    if (input.rerankerSettings === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Reranker settings are required for reranker models.',
        path: ['rerankerSettings'],
      });
      return;
    }

    if (input.rerankerSettings.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL) {
      ctx.addIssue({
        code: 'custom',
        message: 'API key preservation sentinel cannot be used when creating a reranker model.',
        path: ['rerankerSettings', 'apiKey'],
      });
    }
  });

const updateProviderModelInputSchema = z
  .object({
    modelId: entityIdSchema,
    displayName: nonEmptyTextSchema,
    tokenLimit: z.number().int().min(256).max(1000000),
    tokenizerProfile: tokenizerProfileSchema.optional(),
    rerankerSettings: providerModelRerankerSettingsInputSchema.optional(),
  })
  .strict();

export const providerSelectionsDtoSchema = z
  .object({
    providerId: entityIdSchema,
    selectedModels: z.array(providerModelDtoSchema),
    defaultChatModelId: entityIdSchema.nullable(),
    defaultEmbeddingModelId: entityIdSchema.nullable(),
    defaultRerankerModelId: entityIdSchema.nullable().default(null),
  })
  .strict();

export const healthStatusDtoSchema = providerCapabilitySummarySchema
  .extend({
    overall: healthToneSchema,
    database: serviceHealthSchema,
    qdrant: serviceHealthSchema,
    fileVault: serviceHealthSchema,
    backgroundJobs: z
      .object({
        active: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const journalEntryDtoSchema = z
  .object({
    id: entityIdSchema,
    createdAt: isoTimestampSchema,
    level: journalLevelSchema,
    source: journalSourceSchema,
    area: nonEmptyTextSchema,
    event: nonEmptyTextSchema,
    message: z.string(),
    projectId: entityIdSchema.nullable(),
    sessionId: entityIdSchema.nullable(),
    fileId: entityIdSchema.nullable(),
    jobId: entityIdSchema.nullable(),
    providerId: entityIdSchema.nullable(),
    runId: entityIdSchema.nullable(),
    correlationId: entityIdSchema.nullable(),
    durationMs: z.number().int().nonnegative().nullable(),
    details: jsonValueSchema,
    payload: jsonValueSchema.nullable(),
    error: jsonValueSchema.nullable(),
  })
  .strict();

export const listJournalEntriesInputSchema = z
  .object({
    levels: z.array(journalLevelSchema).max(5).optional(),
    areas: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
    sources: z.array(journalSourceSchema).max(9).optional(),
    runId: entityIdSchema.optional(),
    projectId: entityIdSchema.optional(),
    sessionId: entityIdSchema.optional(),
    query: z.string().trim().min(1).max(300).optional(),
    since: isoTimestampSchema.optional(),
    until: isoTimestampSchema.optional(),
    limit: z.number().int().min(1).max(500).default(100),
  })
  .strict();

export const listJournalEntriesResultSchema = z
  .object({
    entries: z.array(journalEntryDtoSchema),
    nextCursor: z.null(),
  })
  .strict();

export const clearJournalEntriesInputSchema = z
  .object({
    levels: z.array(journalLevelSchema).max(5).optional(),
    olderThan: isoTimestampSchema.optional(),
  })
  .strict();

export const clearJournalEntriesResultSchema = z
  .object({
    deletedCount: z.number().int().nonnegative(),
  })
  .strict();

export const fileDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable(),
    originalName: nonEmptyTextSchema,
    mimeType: nonEmptyTextSchema,
    kind: fileKindSchema,
    sha256: nonEmptyTextSchema,
    sizeBytes: z.number().int().nonnegative(),
    status: fileStatusSchema,
    metadata: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const listProjectFilesInputSchema = z
  .object({
    projectId: entityIdSchema,
  })
  .strict();

export const selectAndRegisterFilesInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
  })
  .strict();

export const rejectedFileDtoSchema = z
  .object({
    originalName: nonEmptyTextSchema,
    message: nonEmptyTextSchema,
  })
  .strict();

export const selectAndRegisterFilesResultSchema = z
  .object({
    cancelled: z.boolean(),
    files: z.array(fileDtoSchema),
    rejected: z.array(rejectedFileDtoSchema),
  })
  .strict();

export const memoryItemDtoSchema = z
  .object({
    id: entityIdSchema,
    scopeType: memoryScopeSchema,
    projectId: entityIdSchema.nullable(),
    sessionId: entityIdSchema.nullable(),
    type: memoryTypeSchema,
    status: memoryItemStatusSchema,
    priority: z.number().int(),
    content: nonEmptyTextSchema,
    sourceType: memorySourceTypeSchema,
    sourceMessageId: entityIdSchema.nullable(),
    sourceFileId: entityIdSchema.nullable(),
    pinned: z.boolean(),
    confidence: z.number().min(0).max(1).nullable(),
    metadata: jsonValueSchema,
    // Модель знания памяти (Ф-M): кто этот факт знает. {all:true} — мирознаемо, иначе только holders.
    reachJson: storyReachSchema.default({ all: true, holders: [] }),
    // Позиция версии факта в сюжетной хронологии (= ординал сцены, Ф4b). NULL — память не из завершения.
    storyTimeOrdinal: z.number().int().nullable().default(null),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const memoryCandidateDtoSchema = z
  .object({
    id: entityIdSchema,
    scopeType: memoryScopeSchema,
    projectId: entityIdSchema.nullable(),
    sessionId: entityIdSchema.nullable(),
    type: memoryTypeSchema,
    content: nonEmptyTextSchema,
    confidence: z.number().min(0).max(1).nullable(),
    sourceType: memoryCandidateSourceTypeSchema,
    sourceMessageId: entityIdSchema.nullable(),
    sourceFileId: entityIdSchema.nullable(),
    status: memoryCandidateStatusSchema,
    metadata: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const memoryEventDtoSchema = z
  .object({
    id: entityIdSchema,
    memoryItemId: entityIdSchema.nullable(),
    projectId: entityIdSchema.nullable(),
    sessionId: entityIdSchema.nullable(),
    eventType: nonEmptyTextSchema,
    payload: jsonValueSchema,
    createdAt: isoTimestampSchema,
  })
  .strict();

export const applyStorySceneCompletionReviewResultSchema = z
  .object({
    session: sessionDtoSchema,
    review: storyCompletionReviewPacketSchema,
    promotedMemory: z.array(memoryItemDtoSchema),
    approvedCanonEvents: z.array(storyCodexEventDtoSchema),
  })
  .strict();

export const listActiveMemoryInputSchema = z
  .object({
    scopeType: memoryScopeSchema,
    projectId: entityIdSchema.optional(),
    sessionId: entityIdSchema.optional(),
    sourceFileId: entityIdSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.sourceFileId !== undefined && input.scopeType !== 'file') {
      ctx.addIssue({
        code: 'custom',
        message: 'sourceFileId can only be used with file memory scope.',
        path: ['sourceFileId'],
      });
    }

    if ((input.scopeType === 'file' || input.sourceFileId !== undefined) && !input.projectId) {
      ctx.addIssue({
        code: 'custom',
        message: 'File memory scope requires projectId.',
        path: ['projectId'],
      });
    }
  });

export const createManualMemoryInputSchema = z
  .object({
    scopeType: memoryScopeSchema,
    projectId: entityIdSchema.nullable().optional(),
    sessionId: entityIdSchema.nullable().optional(),
    sourceFileId: entityIdSchema.nullable().optional(),
    type: memoryTypeSchema,
    priority: z.number().int().default(0),
    content: nonEmptyTextSchema,
    pinned: z.boolean().default(false),
    confidence: z.number().min(0).max(1).nullable().optional(),
    metadata: jsonValueSchema.optional(),
  })
  .strict();

export const listProjectMemoryInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
    includeArchived: z.boolean().default(false),
  })
  .strict();

export const listMemoryItemHistoryInputSchema = z
  .object({
    projectId: entityIdSchema,
    memoryItemId: entityIdSchema,
  })
  .strict();

export const updateMemoryItemInputSchema = z
  .object({
    id: entityIdSchema,
    type: memoryTypeSchema.optional(),
    content: nonEmptyTextSchema.optional(),
    priority: z.number().int().optional(),
    pinned: z.boolean().optional(),
    status: memoryItemStatusSchema.optional(),
    metadata: jsonValueSchema.optional(),
    // Правка reach памяти на странице памяти (кто знает факт).
    reachJson: storyReachSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const hasUpdate =
      input.type !== undefined ||
      input.content !== undefined ||
      input.priority !== undefined ||
      input.pinned !== undefined ||
      input.status !== undefined ||
      input.metadata !== undefined ||
      input.reachJson !== undefined;

    if (!hasUpdate) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one memory item field must be updated.',
        path: [],
      });
    }
  });

export const deleteMemoryInputSchema = z
  .object({
    id: entityIdSchema,
  })
  .strict();

export const listMemoryCandidatesInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
    status: memoryCandidateStatusSchema.default('pending'),
  })
  .strict();

export const approveMemoryCandidateInputSchema = z
  .object({
    candidateId: entityIdSchema,
    content: nonEmptyTextSchema.optional(),
    type: memoryTypeSchema.optional(),
    priority: z.number().int().default(0),
    pinned: z.boolean().default(false),
  })
  .strict();

export const rejectMemoryCandidateInputSchema = z
  .object({
    candidateId: entityIdSchema,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const extractMemoryCandidatesInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    limit: z.number().int().min(1).max(80).default(30),
  })
  .strict();

export const refreshSummaryInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    recentWindow: z.number().int().min(1).max(100).default(50),
    limit: z.number().int().min(1).max(500).default(200),
  })
  .strict();

export const listMemoryEventsInputSchema = z
  .object({
    projectId: entityIdSchema.optional(),
    sessionId: entityIdSchema.optional(),
    memoryItemId: entityIdSchema.optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.projectId || input.sessionId || input.memoryItemId) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'Memory events require projectId, sessionId, or memoryItemId.',
      path: ['projectId'],
    });
  });

export const backgroundJobDtoSchema = z
  .object({
    id: entityIdSchema,
    type: nonEmptyTextSchema,
    status: jobStatusSchema,
    scopeType: jobScopeSchema,
    projectId: entityIdSchema.nullable(),
    sessionId: entityIdSchema.nullable(),
    fileId: entityIdSchema.nullable(),
    progress: z.number().min(0).max(1),
    userStatus: nonEmptyTextSchema,
    details: jsonValueSchema,
    error: jsonValueSchema.nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
    startedAt: nullableIsoTimestampSchema,
    finishedAt: nullableIsoTimestampSchema,
  })
  .strict();

export const createJobInputSchema = z
  .object({
    type: nonEmptyTextSchema,
    userStatus: nonEmptyTextSchema,
    status: jobStatusSchema.optional(),
    scopeType: jobScopeSchema.default('app'),
    projectId: entityIdSchema.nullable().optional(),
    sessionId: entityIdSchema.nullable().optional(),
    fileId: entityIdSchema.nullable().optional(),
    progress: z.number().min(0).max(1).default(0),
    details: jsonValueSchema.optional(),
  })
  .strict();

export const updateJobInputSchema = z
  .object({
    id: entityIdSchema,
    status: jobStatusSchema.optional(),
    progress: z.number().min(0).max(1).optional(),
    userStatus: nonEmptyTextSchema.optional(),
    details: jsonValueSchema.optional(),
    error: jsonValueSchema.nullable().optional(),
  })
  .strict();

export const ipcContracts = {
  'setup:getStatus': {
    input: emptyPayloadSchema,
    output: setupStatusDtoSchema,
  },
  'setup:complete': {
    input: completeSetupInputSchema,
    output: setupStatusDtoSchema,
  },
  'settings:get': {
    input: getAppSettingInputSchema,
    output: appSettingDtoSchema,
  },
  'settings:set': {
    input: setAppSettingInputSchema,
    output: appSettingDtoSchema,
  },
  'projects:list': {
    input: listProjectsInputSchema,
    output: z.array(projectDtoSchema),
  },
  'projects:get': {
    input: z.object({ id: entityIdSchema }).strict(),
    output: projectDtoSchema.nullable(),
  },
  'projects:create': {
    input: createProjectInputSchema,
    output: projectDtoSchema,
  },
  'projects:createChat': {
    input: createChatProjectInputSchema,
    output: createChatProjectResultSchema,
  },
  'projects:createStory': {
    input: createStoryProjectInputSchema,
    output: createStoryProjectResultSchema,
  },
  'projects:selectStoryTemplate': {
    input: selectStoryTemplateInputSchema,
    output: projectDtoSchema,
  },
  'projects:updateStoryDraft': {
    input: updateStoryDraftInputSchema,
    output: projectDtoSchema,
  },
  'projects:updateStoryParameters': {
    input: updateStoryParametersInputSchema,
    output: projectDtoSchema,
  },
  'projects:updateStoryCanvasLayout': {
    input: updateStoryCanvasLayoutInputSchema,
    output: projectDtoSchema,
  },
  'projectAiChats:getSettings': {
    input: getProjectAiChatSettingsInputSchema,
    output: projectAiChatSettingsDtoSchema,
  },
  'projectAiChats:updateSettings': {
    input: updateProjectAiChatSettingsInputSchema,
    output: projectAiChatSettingsDtoSchema,
  },
  'projectAiChats:listSettings': {
    input: listProjectAiChatSettingsInputSchema,
    output: z.array(projectAiChatSettingsDtoSchema),
  },
  'projectAiChats:deleteSettings': {
    input: deleteProjectAiChatSettingsInputSchema,
    output: z.object({ deleted: z.boolean() }).strict(),
  },
  'projects:updateDetails': {
    input: updateProjectDetailsInputSchema,
    output: projectDtoSchema,
  },
  'projects:delete': {
    input: z.object({ id: entityIdSchema }).strict(),
    output: z.object({ id: entityIdSchema }).strict(),
  },
  'projects:getConfiguration': {
    input: z.object({ projectId: entityIdSchema }).strict(),
    output: projectConfigurationDtoSchema,
  },
  'projects:updateConfiguration': {
    input: projectConfigurationDtoSchema,
    output: projectConfigurationDtoSchema,
  },
  'sessions:list': {
    input: z.object({ projectId: entityIdSchema }).strict(),
    output: z.array(sessionDtoSchema),
  },
  'sessions:get': {
    input: z.object({ id: entityIdSchema }).strict(),
    output: sessionDtoSchema.nullable(),
  },
  'sessions:create': {
    input: createSessionInputSchema,
    output: sessionDtoSchema,
  },
  'sessions:update': {
    input: updateSessionInputSchema,
    output: sessionDtoSchema,
  },
  'sessions:delete': {
    input: z.object({ id: entityIdSchema }).strict(),
    output: z
      .object({
        id: entityIdSchema,
        projectId: entityIdSchema,
      })
      .strict(),
  },
  'storyScenes:create': {
    input: createStorySceneInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:updatePreparation': {
    input: updateStoryScenePreparationInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:draftInitialGoals': {
    input: draftStorySceneInitialGoalsInputSchema,
    output: draftStorySceneInitialGoalsResultSchema,
  },
  'storyScenes:getLiveSceneState': {
    input: getStoryLiveSceneStateInputSchema,
    output: storyLiveSceneStateDtoSchema,
  },
  'storyScenes:applyGmStateEdit': {
    input: applyStoryGmStateEditInputSchema,
    output: storyLiveSceneStateDtoSchema,
  },
  'storyScenes:changeSceneLocation': {
    input: changeStorySceneLocationInputSchema,
    output: storyLiveSceneStateDtoSchema,
  },
  'storyScenes:addSceneCharacter': {
    input: addStorySceneCharacterInputSchema,
    output: addStorySceneCharacterResultSchema,
  },
  'storyScenes:listSceneRevisions': {
    input: listStorySceneRevisionsInputSchema,
    output: listStorySceneRevisionsResultSchema,
  },
  'storyScenes:revertScene': {
    input: revertStorySceneInputSchema,
    output: revertStorySceneResultSchema,
  },
  'storyScenes:updatePlayerRole': {
    input: updateStoryScenePlayerRoleInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:updateSceneDirection': {
    input: updateStorySceneDirectionInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:updateSceneActorTuning': {
    input: updateStorySceneActorTuningInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:confirmPreparation': {
    input: confirmStoryScenePreparationInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:resetGenerated': {
    input: storySceneCompletionScopeInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:complete': {
    input: storySceneCompletionScopeInputSchema,
    output: completeStorySceneResultSchema,
  },
  // Посекционный сбор завершения: клиент с экрана завершения гоняет секции по одной.
  'storyScenes:startCompletionGathering': {
    input: storySceneCompletionScopeInputSchema,
    output: storyCompletionGatheringResultSchema,
  },
  'storyScenes:runCompletionSection': {
    input: runStoryCompletionSectionInputSchema,
    output: storyCompletionGatheringResultSchema,
  },
  'storyScenes:cancelCompletionGathering': {
    input: storySceneCompletionScopeInputSchema,
    output: sessionDtoSchema,
  },
  'storyScenes:finalizeCompletionGathering': {
    input: storySceneCompletionScopeInputSchema,
    output: completeStorySceneResultSchema,
  },
  'storyScenes:getCompletionReview': {
    input: storySceneCompletionScopeInputSchema,
    output: storyCompletionReviewPacketSchema.nullable(),
  },
  'storyScenes:applyCompletionReview': {
    input: storyCompletionReviewApplyInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:applyCompletionReviewStep': {
    input: storyCompletionReviewApplyStepInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionSummary': {
    input: storyCompletionReviewRegenerateSceneSummaryInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionMemoryReflection': {
    input: storyCompletionReviewRegenerateMemoryReflectionInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionCanonFact': {
    input: storyCompletionReviewRegenerateCanonFactInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionStoryline': {
    input: storyCompletionReviewRegenerateStorylineInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionRelationChange': {
    input: storyCompletionReviewRegenerateRelationChangeInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionAttributeChange': {
    input: storyCompletionReviewRegenerateAttributeChangeInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionBeliefChange': {
    input: storyCompletionReviewRegenerateBeliefChangeInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:regenerateCompletionPhantomChange': {
    input: storyCompletionReviewRegeneratePhantomChangeInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storyScenes:finalizeCompletionReview': {
    input: storyCompletionReviewFinalizeInputSchema,
    output: applyStorySceneCompletionReviewResultSchema,
  },
  'storySceneCheckpoints:list': {
    input: storySceneCheckpointScopeInputSchema,
    output: z.array(storySceneCheckpointDtoSchema),
  },
  'storySceneCheckpoints:update': {
    input: updateStorySceneCheckpointInputSchema,
    output: storySceneCheckpointDtoSchema,
  },
  'storySceneCheckpoints:approve': {
    input: storySceneCheckpointItemScopeInputSchema,
    output: storySceneCheckpointDtoSchema,
  },
  'storySceneCheckpoints:exclude': {
    input: storySceneCheckpointItemScopeInputSchema,
    output: storySceneCheckpointDtoSchema,
  },
  'storySceneCheckpoints:regenerate': {
    input: regenerateStorySceneCheckpointInputSchema,
    output: storySceneCheckpointDtoSchema,
  },
  'storyReadiness:getChecklist': {
    input: getStoryReadinessChecklistInputSchema,
    output: getStoryReadinessChecklistOutputSchema,
  },
  'storyCodex:listEntityKinds': {
    input: emptyPayloadSchema,
    output: z.array(storyCodexEntityKindDtoSchema),
  },
  'storyCodex:listEntities': {
    input: listStoryCodexEntitiesInputSchema,
    output: z.array(storyCodexEntityDtoSchema),
  },
  'storyCodex:createEntity': {
    input: createStoryCodexEntityInputSchema,
    output: storyCodexEntityDtoSchema,
  },
  'storyCodex:updateEntity': {
    input: updateStoryCodexEntityInputSchema,
    output: storyCodexEntityDtoSchema,
  },
  'storyCodex:archiveEntity': {
    input: archiveStoryCodexRecordInputSchema,
    output: storyCodexEntityDtoSchema,
  },
  'storyCodex:listEntityPerspectives': {
    input: listStoryEntityPerspectivesInputSchema,
    output: z.array(storySubjectiveStateDtoSchema),
  },
  'storyCodex:revealAttribute': {
    input: revealStoryAttributeInputSchema,
    output: storySubjectiveStateDtoSchema.nullable(),
  },
  'storyCodex:authorRelationPerspective': {
    input: authorRelationPerspectiveInputSchema,
    output: storySubjectiveStateDtoSchema.nullable(),
  },
  'storyCodex:authorCharacterBelief': {
    input: authorCharacterBeliefInputSchema,
    output: storySubjectiveStateDtoSchema.nullable(),
  },
  'storyCodex:updateEntityPerspective': {
    input: updateStoryEntityPerspectiveInputSchema,
    output: storySubjectiveStateDtoSchema,
  },
  'storyCodex:deleteEntityPerspective': {
    input: deleteStoryEntityPerspectiveInputSchema,
    output: z.object({ id: entityIdSchema }).strict(),
  },
  'storyCodex:listProfileFields': {
    input: listStoryProfileFieldsInputSchema,
    output: z.array(storyProfileFieldDtoSchema),
  },
  'storyCodex:createProfileField': {
    input: createStoryProfileFieldInputSchema,
    output: storyProfileFieldDtoSchema,
  },
  'storyCodex:updateProfileField': {
    input: updateStoryProfileFieldInputSchema,
    output: storyProfileFieldDtoSchema,
  },
  'storyCodex:listProfileFieldGroups': {
    input: listStoryProfileFieldGroupsInputSchema,
    output: z.array(storyProfileFieldGroupDtoSchema),
  },
  'storyCodex:createProfileFieldGroup': {
    input: createStoryProfileFieldGroupInputSchema,
    output: storyProfileFieldGroupDtoSchema,
  },
  'storyCodex:renameProfileFieldGroup': {
    input: renameStoryProfileFieldGroupInputSchema,
    output: storyProfileFieldGroupDtoSchema,
  },
  'storyCodex:deleteProfileFieldGroup': {
    input: deleteStoryProfileFieldGroupInputSchema,
    output: z.object({ id: entityIdSchema, movedFieldCount: z.number().int().min(0) }).strict(),
  },
  'storyCodex:reorderProfileFieldGroups': {
    input: reorderStoryProfileFieldGroupsInputSchema,
    output: z.array(storyProfileFieldGroupDtoSchema),
  },
  'storyLibrary:listTemplates': {
    input: listStoryAttributeLibraryInputSchema,
    output: z.array(storyAttributeLibraryTemplateDtoSchema),
  },
  'storyLibrary:createTemplate': {
    input: createStoryAttributeLibraryTemplateInputSchema,
    output: storyAttributeLibraryTemplateDtoSchema,
  },
  'storyLibrary:updateTemplate': {
    input: updateStoryAttributeLibraryTemplateInputSchema,
    output: storyAttributeLibraryTemplateDtoSchema,
  },
  'storyLibrary:deleteTemplate': {
    input: deleteStoryAttributeLibraryTemplateInputSchema,
    output: z.object({ id: entityIdSchema }).strict(),
  },
  'storyLibrary:assist': {
    input: storyAttributeLibraryAssistInputSchema,
    output: storyAttributeLibraryAssistResultSchema,
  },
  'storyLibrary:listGroups': {
    input: listStoryAttributeLibraryGroupsInputSchema,
    output: z.array(storyAttributeLibraryGroupDtoSchema),
  },
  'storyLibrary:createGroup': {
    input: createStoryAttributeLibraryGroupInputSchema,
    output: storyAttributeLibraryGroupDtoSchema,
  },
  'storyLibrary:renameGroup': {
    input: renameStoryAttributeLibraryGroupInputSchema,
    output: storyAttributeLibraryGroupDtoSchema,
  },
  'storyLibrary:deleteGroup': {
    input: deleteStoryAttributeLibraryGroupInputSchema,
    output: z.object({ id: entityIdSchema, movedTemplateCount: z.number().int().min(0) }).strict(),
  },
  'storyLibrary:reorderGroups': {
    input: reorderStoryAttributeLibraryGroupsInputSchema,
    output: z.array(storyAttributeLibraryGroupDtoSchema),
  },
  'storyCodex:listEvents': {
    input: listStoryCodexEventsInputSchema,
    output: z.array(storyCodexEventDtoSchema),
  },
  'storyCodex:createEvent': {
    input: createStoryCodexEventInputSchema,
    output: storyCodexEventDtoSchema,
  },
  'storyCodex:updateEvent': {
    input: updateStoryCodexEventInputSchema,
    output: storyCodexEventDtoSchema,
  },
  'storyCodex:archiveEvent': {
    input: archiveStoryCodexRecordInputSchema,
    output: storyCodexEventDtoSchema,
  },
  'storyCodex:listRelations': {
    input: listStoryCodexRelationsInputSchema,
    output: z.array(storyCodexRelationDtoSchema),
  },
  'storyCodex:createRelation': {
    input: createStoryCodexRelationInputSchema,
    output: storyCodexRelationDtoSchema,
  },
  'storyCodex:updateRelation': {
    input: updateStoryCodexRelationInputSchema,
    output: storyCodexRelationDtoSchema,
  },
  'storyCodex:archiveRelation': {
    input: archiveStoryCodexRecordInputSchema,
    output: storyCodexRelationDtoSchema,
  },
  'storyCodex:listRelationHistory': {
    input: listStoryRelationHistoryInputSchema,
    output: z.array(storyRelationHistoryEntryDtoSchema),
  },
  'storyCodex:listAttributeHistory': {
    input: listStoryAttributeHistoryInputSchema,
    output: z.array(storyAttributeHistoryEntryDtoSchema),
  },
  'copilot:ensureLibraryScope': {
    input: emptyPayloadSchema,
    output: ensureCopilotLibraryScopeResultSchema,
  },
  'copilot:createThread': {
    input: createCopilotThreadInputSchema,
    output: copilotThreadDtoSchema,
  },
  'copilot:listThreads': {
    input: listCopilotThreadsInputSchema,
    output: z.array(copilotThreadDtoSchema),
  },
  'copilot:closeThread': {
    input: closeCopilotThreadInputSchema,
    output: copilotThreadDtoSchema,
  },
  'copilot:deleteThread': {
    input: deleteCopilotThreadInputSchema,
    output: deleteCopilotThreadResultSchema,
  },
  'copilot:createProposal': {
    input: createCopilotProposalInputSchema,
    output: copilotProposalDtoSchema,
  },
  'copilot:listProposals': {
    input: listCopilotProposalsInputSchema,
    output: z.array(copilotProposalDtoSchema),
  },
  'copilot:applyProposal': {
    input: applyCopilotProposalInputSchema,
    output: applyCopilotProposalOutputSchema,
  },
  'copilot:rejectProposal': {
    input: rejectCopilotProposalInputSchema,
    output: copilotProposalDtoSchema,
  },
  'copilot:sendTurn': {
    input: sendCopilotTurnInputSchema,
    output: sendCopilotTurnResultSchema,
  },
  'copilot:cancelTurn': {
    input: cancelCopilotTurnInputSchema,
    output: cancelCopilotTurnResultSchema,
  },
  'copilot:regenerateTurn': {
    input: regenerateCopilotTurnInputSchema,
    output: sendCopilotTurnResultSchema,
  },
  'messages:listRecent': {
    input: listRecentMessagesInputSchema,
    output: z.array(messageDtoSchema),
  },
  'messages:listPage': {
    input: listMessagesPageInputSchema,
    output: messagePageDtoSchema,
  },
  'messages:getAround': {
    input: getMessagesAroundInputSchema,
    output: messagePageDtoSchema,
  },
  'messages:search': {
    input: searchMessagesInputSchema,
    output: z.array(messageSearchResultDtoSchema),
  },
  'messages:append': {
    input: appendMessageInputSchema,
    output: messageDtoSchema,
  },
  'messages:update': {
    input: updateMessageInputSchema,
    output: messageDtoSchema,
  },
  'messages:delete': {
    input: deleteMessageInputSchema,
    output: deleteMessageResultSchema,
  },
  'messages:deleteAfter': {
    input: deleteMessagesAfterInputSchema,
    output: deleteMessagesAfterResultSchema,
  },
  'chatRuntime:sendMessage': {
    input: sendChatMessageInputSchema,
    output: sendChatMessageResultSchema,
  },
  'chatRuntime:rollbackToMessage': {
    input: rollbackChatMessageInputSchema,
    output: sendChatMessageResultSchema,
  },
  'chatRuntime:regenerateAssistantMessage': {
    input: regenerateAssistantMessageInputSchema,
    output: sendChatMessageResultSchema,
  },
  'chatRuntime:getContextState': {
    input: z.object({ projectId: entityIdSchema, sessionId: entityIdSchema }).strict(),
    output: chatContextStateSchema,
  },
  'storyRuntime:sendTurn': {
    input: sendStoryTurnInputSchema,
    output: sendChatMessageResultSchema,
  },
  'storyRuntime:playTurnSync': {
    input: sendStoryTurnInputSchema,
    output: z
      .object({
        result: sendChatMessageResultSchema,
        trace: chatMessageTraceDtoSchema.nullable(),
      })
      .strict(),
  },
  // B4/А1: ambient-ход (сцена движется сама, без реплики игрока). Синхронный (как playTurnSync):
  // возвращает {result, trace}. НПС инициируют по своей повестке (агенда А0 + молчание Ф1 + повис Ф5).
  'storyRuntime:advanceScene': {
    input: advanceStorySceneInputSchema,
    output: z
      .object({
        result: sendChatMessageResultSchema,
        trace: chatMessageTraceDtoSchema.nullable(),
      })
      .strict(),
  },
  'storyRuntime:generateChoices': {
    input: generateStoryChoicesInputSchema,
    output: generateStoryChoicesResultSchema,
  },
  'storyRuntime:rollbackToMessage': {
    input: rollbackChatMessageInputSchema,
    output: sendChatMessageResultSchema,
  },
  'storyRuntime:regenerateAssistantMessage': {
    input: regenerateAssistantMessageInputSchema,
    output: sendChatMessageResultSchema,
  },
  'storyRuntime:cancelTurn': {
    input: z.object({ projectId: entityIdSchema, sessionId: entityIdSchema }).strict(),
    output: z.object({ cancelled: z.boolean() }).strict(),
  },
  'storyRuntime:getContextState': {
    input: z.object({ projectId: entityIdSchema, sessionId: entityIdSchema }).strict(),
    output: chatContextStateSchema,
  },
  'storyRuntime:getCharacterSceneKnowledge': {
    input: z
      .object({
        projectId: entityIdSchema,
        sessionId: entityIdSchema,
        entityId: entityIdSchema,
        sceneEntityIds: z.array(z.string().trim().min(1)).default([]),
        presentEntityIds: z.array(z.string().trim().min(1)).default([]),
        seedQuery: z.string().default(''),
      })
      .strict(),
    output: z
      .object({
        profileContext: z.string().nullable(),
        subjectiveContext: z.string().nullable(),
        relationFacts: z.array(z.string()),
        canonContext: z.string().nullable(),
        memories: z.array(z.string()),
      })
      .strict(),
  },
  'storyRuntime:recallCharacterMemories': {
    input: z
      .object({
        projectId: entityIdSchema,
        sessionId: entityIdSchema,
        entityId: entityIdSchema,
        query: z.string().trim().min(1).max(600),
      })
      .strict(),
    output: z
      .object({
        memories: z.array(z.string()),
        canonContext: z.string().nullable(),
      })
      .strict(),
  },
  'storyRuntime:listPendingSubjectiveProposals': {
    input: z.object({ projectId: entityIdSchema, sessionId: entityIdSchema }).strict(),
    output: z.array(storySubjectiveProposalDtoSchema),
  },
  'storyRuntime:approveSubjectiveProposal': {
    input: reviewStorySubjectiveProposalInputSchema,
    output: storySubjectiveProposalReviewResultSchema,
  },
  'storyRuntime:rejectSubjectiveProposal': {
    input: reviewStorySubjectiveProposalInputSchema,
    output: storySubjectiveProposalReviewResultSchema,
  },
  'storyRuntime:applySubjectiveProposal': {
    input: reviewStorySubjectiveProposalInputSchema,
    output: storySubjectiveProposalReviewResultSchema,
  },
  'messageTraces:get': {
    input: getChatMessageTraceInputSchema,
    output: chatMessageTraceDtoSchema.nullable(),
  },
  'providers:list': {
    input: emptyPayloadSchema,
    output: z.array(providerDtoSchema),
  },
  'providers:listModels': {
    input: listProviderModelsInputSchema,
    output: z.array(providerModelDtoSchema),
  },
  'providers:saveOpenAiCompatible': {
    input: saveOpenAiCompatibleProviderInputSchema,
    output: providerDtoSchema,
  },
  'providers:updateOpenAiCompatible': {
    input: updateOpenAiCompatibleProviderInputSchema,
    output: providerDtoSchema,
  },
  'providers:setEnabled': {
    input: setProviderEnabledInputSchema,
    output: providerDtoSchema,
  },
  'providers:probeOpenAiCompatible': {
    input: probeOpenAiCompatibleProviderInputSchema,
    output: probeOpenAiCompatibleProviderResultSchema,
  },
  'providers:syncModels': {
    input: syncProviderModelsInputSchema,
    output: z.array(providerModelDtoSchema),
  },
  'models:getDefaultSelection': {
    input: emptyPayloadSchema,
    output: defaultModelSelectionSchema,
  },
  'models:setDefaultSelection': {
    input: defaultModelSelectionSchema,
    output: defaultModelSelectionSchema,
  },
  'models:setDefaultProvider': {
    input: z.object({ providerId: entityIdSchema.nullable() }).strict(),
    output: defaultModelSelectionSchema,
  },
  'models:getProviderSelections': {
    input: z.object({ providerId: entityIdSchema }).strict(),
    output: providerSelectionsDtoSchema,
  },
  'models:addProviderModel': {
    input: addProviderModelInputSchema,
    output: providerModelDtoSchema,
  },
  'models:updateProviderModel': {
    input: updateProviderModelInputSchema,
    output: providerModelDtoSchema,
  },
  'models:removeProviderModelSelection': {
    input: z
      .object({
        providerId: entityIdSchema,
        modelId: entityIdSchema,
      })
      .strict(),
    output: z.object({ providerId: entityIdSchema }).strict(),
  },
  'models:setDefaultProviderModel': {
    input: z
      .object({
        providerId: entityIdSchema,
        modelType: providerModelSelectionTypeSchema,
        modelId: entityIdSchema.nullable(),
      })
      .strict(),
    output: defaultModelSelectionSchema,
  },
  'health:get': {
    input: emptyPayloadSchema,
    output: healthStatusDtoSchema,
  },
  'journal:list': {
    input: listJournalEntriesInputSchema,
    output: listJournalEntriesResultSchema,
  },
  'journal:clear': {
    input: clearJournalEntriesInputSchema,
    output: clearJournalEntriesResultSchema,
  },
  'files:listProjectFiles': {
    input: listProjectFilesInputSchema,
    output: z.array(fileDtoSchema),
  },
  'files:selectAndRegister': {
    input: selectAndRegisterFilesInputSchema,
    output: selectAndRegisterFilesResultSchema,
  },
  'memory:listActive': {
    input: listActiveMemoryInputSchema,
    output: z.array(memoryItemDtoSchema),
  },
  'memory:createManual': {
    input: createManualMemoryInputSchema,
    output: memoryItemDtoSchema,
  },
  'memory:listProjectMemory': {
    input: listProjectMemoryInputSchema,
    output: z.array(memoryItemDtoSchema),
  },
  'memory:listItemHistory': {
    input: listMemoryItemHistoryInputSchema,
    output: z.array(memoryItemDtoSchema),
  },
  'memory:update': {
    input: updateMemoryItemInputSchema,
    output: memoryItemDtoSchema,
  },
  'memory:delete': {
    input: deleteMemoryInputSchema,
    output: memoryItemDtoSchema,
  },
  'memory:listCandidates': {
    input: listMemoryCandidatesInputSchema,
    output: z.array(memoryCandidateDtoSchema),
  },
  'memory:approveCandidate': {
    input: approveMemoryCandidateInputSchema,
    output: memoryItemDtoSchema,
  },
  'memory:rejectCandidate': {
    input: rejectMemoryCandidateInputSchema,
    output: memoryCandidateDtoSchema,
  },
  'memory:extractCandidates': {
    input: extractMemoryCandidatesInputSchema,
    output: backgroundJobDtoSchema,
  },
  'memory:refreshSummary': {
    input: refreshSummaryInputSchema,
    output: backgroundJobDtoSchema,
  },
  'memory:reindex': {
    input: emptyPayloadSchema,
    output: backgroundJobDtoSchema,
  },
  'memory:listEvents': {
    input: listMemoryEventsInputSchema,
    output: z.array(memoryEventDtoSchema),
  },
  'jobs:create': {
    input: createJobInputSchema,
    output: backgroundJobDtoSchema,
  },
  'jobs:update': {
    input: updateJobInputSchema,
    output: backgroundJobDtoSchema,
  },
  'jobs:listActive': {
    input: emptyPayloadSchema,
    output: z.array(backgroundJobDtoSchema),
  },
} as const;

export type IpcChannel = keyof typeof ipcContracts;
export type IpcRequest<C extends IpcChannel> = z.input<(typeof ipcContracts)[C]['input']>;
export type IpcResponse<C extends IpcChannel> = z.output<(typeof ipcContracts)[C]['output']>;
export type ChatStreamEvent = z.output<typeof chatStreamEventSchema>;
export type StoryStreamEvent = ChatStreamEvent;

export function isIpcChannel(channel: string): channel is IpcChannel {
  return Object.prototype.hasOwnProperty.call(ipcContracts, channel);
}
