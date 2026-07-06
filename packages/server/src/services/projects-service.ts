import type { ProjectDeletionTargets, Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type { ProviderModelRow } from '@main/db/schema';
import type { FileVaultClient } from '@main/files/file-vault-client';
import {
  buildProjectConfiguration,
  mergeProjectConfigurationSettings,
} from '@main/projects/project-configuration';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { looksLikeRerankerModel } from '@shared/lib/model-classification';
import {
  createSliceOfLifeCanonProfileFields,
  createSliceOfLifeCharacterProfileFields,
  createSliceOfLifeFactionProfileFields,
  createSliceOfLifeItemProfileFields,
  createSliceOfLifeLocationProfileFields,
  createSliceOfLifeMagicSystemProfileFields,
  createSliceOfLifeSpeciesProfileFields,
  createSliceOfLifeStorylineProfileFields,
  createStoryCanonSystemProfileFields,
  createStoryCharacterSystemProfileFields,
  createStoryFactionSystemProfileFields,
  createStoryItemSystemProfileFields,
  createStoryLocationSystemProfileFields,
  createStoryMagicSystemSystemProfileFields,
  createStorySpeciesSystemProfileFields,
  createStoryStorylineSystemProfileFields,
} from '@main/story/story-profile-field-seeds';
import {
  isStoryParameterGenreNsfw,
  storyProjectDraftSettingsSchema,
  type StoryCanvasLayout,
  type StoryParameters,
  type StoryProjectDraftSettings,
} from '@shared/story-settings';
import { STORY_DEFAULT_FIELD_GROUP_SEEDS } from '@shared/story-profile-field-groups';
import { isCopilotLibraryProjectSettings } from '@shared/story-copilot';
import { mapProject, mapSession } from './mappers';
import { getDefaultSelection } from './model-selection-service';

const DEFAULT_CHAT_SESSION_TITLE = 'Основная сессия';
const STORY_PROJECT_SETTINGS_VERSION = 3;

export type ProjectsService = {
  list(input?: IpcRequest<'projects:list'>): Promise<IpcResponse<'projects:list'>>;
  get(input: IpcRequest<'projects:get'>): Promise<IpcResponse<'projects:get'>>;
  create(input: IpcRequest<'projects:create'>): Promise<IpcResponse<'projects:create'>>;
  createChat(input: IpcRequest<'projects:createChat'>): Promise<IpcResponse<'projects:createChat'>>;
  createStory(
    input: IpcRequest<'projects:createStory'>,
  ): Promise<IpcResponse<'projects:createStory'>>;
  selectStoryTemplate(
    input: IpcRequest<'projects:selectStoryTemplate'>,
  ): Promise<IpcResponse<'projects:selectStoryTemplate'>>;
  updateStoryDraft(
    input: IpcRequest<'projects:updateStoryDraft'>,
  ): Promise<IpcResponse<'projects:updateStoryDraft'>>;
  updateStoryParameters(
    input: IpcRequest<'projects:updateStoryParameters'>,
  ): Promise<IpcResponse<'projects:updateStoryParameters'>>;
  updateStoryCanvasLayout(
    input: IpcRequest<'projects:updateStoryCanvasLayout'>,
  ): Promise<IpcResponse<'projects:updateStoryCanvasLayout'>>;
  updateDetails(
    input: IpcRequest<'projects:updateDetails'>,
  ): Promise<IpcResponse<'projects:updateDetails'>>;
  delete(input: IpcRequest<'projects:delete'>): Promise<IpcResponse<'projects:delete'>>;
  getConfiguration(
    input: IpcRequest<'projects:getConfiguration'>,
  ): Promise<IpcResponse<'projects:getConfiguration'>>;
  updateConfiguration(
    input: IpcRequest<'projects:updateConfiguration'>,
  ): Promise<IpcResponse<'projects:updateConfiguration'>>;
};

export type ProjectsServiceDependencies = {
  readonly fileVault?: Pick<FileVaultClient, 'delete'>;
  readonly semanticIndex?: Pick<SemanticIndex, 'deleteByIds'>;
  readonly ensureSemanticCollections?: () => Promise<void>;
};

export function createProjectsService(
  repositories: Repositories,
  dependencies: ProjectsServiceDependencies = {},
): ProjectsService {
  return {
    async list(input) {
      const parsed = ipcContracts['projects:list'].input.parse(input);
      const rows = await repositories.projects.listProjects(parsed);

      // Скрытый служебный проект-контейнер соавтора библиотеки (см. copilot-service.ts
      // ensureLibraryScope, @shared/story-copilot.ts) НЕ должен светиться нигде в UI — пользователь
      // никогда не выбирает и не видит его как проект. Фильтр — на сырых строках (settings_json),
      // ДО mapProject: DTO не несёт settings.systemRole наружу.
      return rows
        .filter((row) => !isCopilotLibraryProjectSettings(decodeJson<unknown>(row.settings_json)))
        .map(mapProject);
    },

    async get(input) {
      const parsed = ipcContracts['projects:get'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.id);

      if (!project) {
        return null;
      }

      await repositories.projects.markOpened(project.id);

      return mapProject((await repositories.projects.getProject(project.id)) ?? project);
    },

    async create(input) {
      const parsed = ipcContracts['projects:create'].input.parse(input);

      return mapProject(
        await repositories.projects.createProject({
          title: parsed.title,
          type: parsed.type,
          language: parsed.language,
          nsfw: parsed.nsfw,
          tags: parsed.tags,
          ...(parsed.providerId !== undefined ? { providerId: parsed.providerId } : {}),
          ...(parsed.chatModelId !== undefined ? { chatModelId: parsed.chatModelId } : {}),
          ...(parsed.embeddingModelId !== undefined
            ? { embeddingModelId: parsed.embeddingModelId }
            : {}),
          ...(parsed.settings !== undefined ? { settings: parsed.settings } : {}),
        }),
      );
    },

    async createChat(input) {
      const parsed = ipcContracts['projects:createChat'].input.parse(input);
      const modelSelection = await validateChatModelSelection(repositories, {
        providerId: parsed.providerId ?? null,
        chatModelId: parsed.chatModelId ?? null,
        embeddingModelId: parsed.embeddingModelId ?? null,
      });
      const { project, defaultSession } =
        await repositories.projects.createChatProjectWithDefaultSession({
          title: parsed.title,
          type: 'chat',
          language: parsed.language,
          nsfw: parsed.nsfw,
          tags: parsed.tags,
          providerId: modelSelection.providerId,
          chatModelId: modelSelection.chatModelId,
          embeddingModelId: modelSelection.embeddingModelId,
          settings: {
            chat: {
              filesEnabled: parsed.settings.filesEnabled,
              memoryEnabled: parsed.settings.memoryEnabled,
            },
            createdBy: 'stage-5-create-project-wizard',
            settingsVersion: 1,
          },
          defaultSessionTitle: DEFAULT_CHAT_SESSION_TITLE,
          defaultSessionSettings: {
            createdBy: 'stage-5-create-project-wizard',
            default: true,
            settingsVersion: 1,
          },
        });

      return {
        project: mapProject(project),
        defaultSession: mapSession(defaultSession),
      };
    },

    async createStory(input) {
      const parsed = ipcContracts['projects:createStory'].input.parse(input);
      const defaultSelection =
        parsed.providerId === undefined ? await getDefaultSelection(repositories) : null;
      const modelSelection = await validateChatModelSelection(repositories, {
        providerId: defaultSelection ? defaultSelection.providerId : (parsed.providerId ?? null),
        chatModelId: defaultSelection ? defaultSelection.chatModelId : (parsed.chatModelId ?? null),
        embeddingModelId: defaultSelection
          ? defaultSelection.embeddingModelId
          : (parsed.embeddingModelId ?? null),
      });
      const project = await repositories.projects.createProject({
        title: parsed.title,
        type: 'interactive-story',
        language: parsed.language,
        nsfw: parsed.nsfw,
        tags: parsed.tags,
        providerId: modelSelection.providerId,
        chatModelId: modelSelection.chatModelId,
        embeddingModelId: modelSelection.embeddingModelId,
        rerankerModelId: defaultSelection?.rerankerModelId ?? null,
        settings: createDefaultStoryProjectSettings(),
      });
      await repositories.storyProfileFields.upsertFields({
        projectId: project.id,
        fields: [
          ...createSliceOfLifeCharacterProfileFields(),
          ...createSliceOfLifeLocationProfileFields(),
          ...createSliceOfLifeFactionProfileFields(),
          ...createSliceOfLifeItemProfileFields(),
          ...createSliceOfLifeCanonProfileFields(),
          ...createSliceOfLifeStorylineProfileFields(),
          ...createSliceOfLifeSpeciesProfileFields(),
          ...createSliceOfLifeMagicSystemProfileFields(),
        ],
      });
      // Категории вики сидируются ВСЕГДА при создании Story-проекта (не зависит от выбранного
      // шаблона slice-of-life/system) — в отличие от полей профиля, которые selectStoryTemplate
      // пересеивает под выбранный шаблон. Проект уже создан со справочником групп к моменту выбора
      // шаблона, поэтому в selectStoryTemplate сиды групп не добавляются.
      await repositories.storyProfileFieldGroups.upsertGroups({
        projectId: project.id,
        groups: buildDefaultStoryProfileFieldGroupSeeds(),
      });

      return {
        project: mapProject(project),
      };
    },

    async selectStoryTemplate(input) {
      const parsed = ipcContracts['projects:selectStoryTemplate'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      if (project.type !== 'interactive-story') {
        throw new RangeError('Шаблон можно выбрать только для Story-проекта.');
      }

      const updated = await repositories.projects.updateProjectConfiguration({
        id: project.id,
        providerId: project.provider_id,
        chatModelId: project.chat_model_id,
        embeddingModelId: project.embedding_model_id,
        rerankerModelId: project.reranker_model_id ?? null,
        settings: selectStoryTemplateSettings(project.settings_json, parsed.templateId),
      });
      await repositories.storyProfileFields.upsertFields({
        projectId: project.id,
        fields:
          parsed.templateId === 'slice-of-life'
            ? [
                ...createSliceOfLifeCharacterProfileFields(),
                ...createSliceOfLifeLocationProfileFields(),
                ...createSliceOfLifeFactionProfileFields(),
                ...createSliceOfLifeItemProfileFields(),
                ...createSliceOfLifeCanonProfileFields(),
                ...createSliceOfLifeStorylineProfileFields(),
                ...createSliceOfLifeSpeciesProfileFields(),
                ...createSliceOfLifeMagicSystemProfileFields(),
              ]
            : [
                ...createStoryCharacterSystemProfileFields(),
                ...createStoryLocationSystemProfileFields(),
                ...createStoryFactionSystemProfileFields(),
                ...createStoryItemSystemProfileFields(),
                ...createStoryCanonSystemProfileFields(),
                ...createStoryStorylineSystemProfileFields(),
                ...createStorySpeciesSystemProfileFields(),
                ...createStoryMagicSystemSystemProfileFields(),
              ],
      });

      return mapProject(updated);
    },

    async updateStoryDraft(input) {
      const parsed = ipcContracts['projects:updateStoryDraft'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      if (project.type !== 'interactive-story') {
        throw new RangeError('Черновик можно редактировать только в Story-проекте.');
      }

      const currentStorySettings = readStoryDraftSettings(
        asSettingsRecord(decodeJson<unknown>(project.settings_json)),
      );

      if (currentStorySettings.templateId === null) {
        throw new RangeError('Сначала выберите шаблон истории.');
      }

      return mapProject(
        await repositories.projects.updateProjectConfiguration({
          id: project.id,
          providerId: project.provider_id,
          chatModelId: project.chat_model_id,
          embeddingModelId: project.embedding_model_id,
          rerankerModelId: project.reranker_model_id ?? null,
          settings: updateStoryDraftSettings(
            project.settings_json,
            parsed.draftMarkdown,
            parsed.copilotTrustMode,
          ),
        }),
      );
    },

    async updateStoryParameters(input) {
      const parsed = ipcContracts['projects:updateStoryParameters'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      if (project.type !== 'interactive-story') {
        throw new RangeError('Параметры истории можно редактировать только в Story-проекте.');
      }

      const currentStorySettings = readStoryDraftSettings(
        asSettingsRecord(decodeJson<unknown>(project.settings_json)),
      );

      if (currentStorySettings.templateId === null) {
        throw new RangeError('Сначала выберите шаблон истории.');
      }

      assertStoryParametersAllowedForProject(parsed.parameters, isDbTrue(project.nsfw));

      return mapProject(
        await repositories.projects.updateProjectConfiguration({
          id: project.id,
          providerId: project.provider_id,
          chatModelId: project.chat_model_id,
          embeddingModelId: project.embedding_model_id,
          rerankerModelId: project.reranker_model_id ?? null,
          settings: updateStoryParametersSettings(project.settings_json, parsed.parameters),
        }),
      );
    },

    async updateStoryCanvasLayout(input) {
      const parsed = ipcContracts['projects:updateStoryCanvasLayout'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      if (project.type !== 'interactive-story') {
        throw new RangeError('Карту истории можно сохранять только в Story-проекте.');
      }

      const currentStorySettings = readStoryDraftSettings(
        asSettingsRecord(decodeJson<unknown>(project.settings_json)),
      );

      if (currentStorySettings.templateId === null) {
        throw new RangeError('Сначала выберите шаблон истории.');
      }

      return mapProject(
        await repositories.projects.updateProjectConfiguration({
          id: project.id,
          providerId: project.provider_id,
          chatModelId: project.chat_model_id,
          embeddingModelId: project.embedding_model_id,
          rerankerModelId: project.reranker_model_id ?? null,
          settings: updateStoryCanvasLayoutSettings(project.settings_json, parsed.canvasLayout),
        }),
      );
    },

    async updateDetails(input) {
      const parsed = ipcContracts['projects:updateDetails'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.id);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      return mapProject(
        await repositories.projects.updateProjectDetails({
          id: project.id,
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.nsfw !== undefined ? { nsfw: parsed.nsfw } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        }),
      );
    },

    async delete(input) {
      const parsed = ipcContracts['projects:delete'].input.parse(input);
      const deleted = await repositories.projects.deleteProjectWithExternalCleanup({
        id: parsed.id,
        cleanup: (targets) => deleteExternalProjectResources(targets, dependencies),
      });

      if (!deleted) {
        throw new RangeError('Проект недоступен.');
      }

      return { id: deleted.id };
    },

    async getConfiguration(input) {
      const parsed = ipcContracts['projects:getConfiguration'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      return buildProjectConfiguration(project);
    },

    async updateConfiguration(input) {
      const parsed = ipcContracts['projects:updateConfiguration'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      const modelSelection = await validateProjectModelSelection(repositories, {
        providerId: parsed.providerId,
        chatModelId: parsed.chatModelId,
        embeddingModelId: parsed.embeddingModelId,
        rerankerModelId: parsed.rerankerModelId,
      });
      const updatedProject = await repositories.projects.updateProjectConfiguration({
        id: project.id,
        providerId: modelSelection.providerId,
        chatModelId: modelSelection.chatModelId,
        embeddingModelId: modelSelection.embeddingModelId,
        rerankerModelId: modelSelection.rerankerModelId,
        settings: mergeProjectConfigurationSettings(project.settings_json, parsed),
      });

      return buildProjectConfiguration(updatedProject);
    },
  };
}

/** Разворачивает дефолт-сиды категорий (8 видов × их группы) в плоский список для upsertGroups.
 * isSystem: true у ВСЕХ сидов — это ровно те дефолтные категории, которые миграция 0039 защищает от
 * переименования/удаления (see is_system backfill по (kind_id, key)). */
function buildDefaultStoryProfileFieldGroupSeeds(): readonly {
  readonly kindId: keyof typeof STORY_DEFAULT_FIELD_GROUP_SEEDS;
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
  readonly isSystem: true;
}[] {
  return Object.entries(STORY_DEFAULT_FIELD_GROUP_SEEDS).flatMap(([kindId, seeds]) =>
    seeds.map((seed) => ({
      kindId: kindId as keyof typeof STORY_DEFAULT_FIELD_GROUP_SEEDS,
      key: seed.key,
      label: seed.label,
      sortOrder: seed.sortOrder,
      isSystem: true as const,
    })),
  );
}

function createDefaultStoryProjectSettings(): Record<string, unknown> {
  return {
    createdBy: 'story-rework-project-wizard',
    settingsVersion: STORY_PROJECT_SETTINGS_VERSION,
    story: {
      ...storyProjectDraftSettingsSchema.parse({}),
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
    },
  };
}

function selectStoryTemplateSettings(
  value: unknown,
  templateId: 'slice-of-life',
): Record<string, unknown> {
  const currentSettings = decodeJson<unknown>(value);
  const settings = isRecord(currentSettings) ? currentSettings : {};

  return {
    ...settings,
    createdBy: 'story-rework-project-wizard',
    settingsVersion: STORY_PROJECT_SETTINGS_VERSION,
    story: {
      ...readStoryDraftSettings(settings),
      setupPhase: 'drafting',
      templateId,
    },
  };
}

// Ф8: copilotTrustMode — необязательный аргумент, задаётся симпл-стартом мастера сразу после
// createStory (см. `projects:updateStoryDraft` контракт). undefined НЕ трогает текущее значение
// флага в настройках проекта — только явный boolean переопределяет его.
function updateStoryDraftSettings(
  value: unknown,
  draftMarkdown: string,
  copilotTrustMode?: boolean,
): Record<string, unknown> {
  const currentSettings = decodeJson<unknown>(value);
  const settings = isRecord(currentSettings) ? currentSettings : {};
  const currentStorySettings = readStoryDraftSettings(settings);
  const nextSetupPhase =
    currentStorySettings.templateId === null
      ? 'template-pending'
      : currentStorySettings.setupPhase === 'template-pending'
        ? 'drafting'
        : currentStorySettings.setupPhase;

  return {
    ...settings,
    createdBy: 'story-rework-project-wizard',
    settingsVersion: STORY_PROJECT_SETTINGS_VERSION,
    story: {
      ...currentStorySettings,
      draftMarkdown,
      setupPhase: nextSetupPhase,
      ...(copilotTrustMode === undefined ? {} : { copilotTrustMode }),
    },
  };
}

function updateStoryParametersSettings(
  value: unknown,
  parameters: StoryParameters,
): Record<string, unknown> {
  const currentSettings = decodeJson<unknown>(value);
  const settings = isRecord(currentSettings) ? currentSettings : {};
  const currentStorySettings = readStoryDraftSettings(settings);

  return {
    ...settings,
    createdBy: 'story-rework-project-wizard',
    settingsVersion: STORY_PROJECT_SETTINGS_VERSION,
    story: {
      ...currentStorySettings,
      parameters,
    },
  };
}

function updateStoryCanvasLayoutSettings(
  value: unknown,
  canvasLayout: StoryCanvasLayout,
): Record<string, unknown> {
  const currentSettings = decodeJson<unknown>(value);
  const settings = isRecord(currentSettings) ? currentSettings : {};
  const currentStorySettings = readStoryDraftSettings(settings);

  return {
    ...settings,
    createdBy: 'story-rework-project-wizard',
    settingsVersion: STORY_PROJECT_SETTINGS_VERSION,
    story: {
      ...currentStorySettings,
      canvasLayout,
    },
  };
}

function readStoryDraftSettings(settings: Record<string, unknown>): StoryProjectDraftSettings {
  const storySettings = settings.story;
  const parsed = storyProjectDraftSettingsSchema.safeParse(
    isRecord(storySettings) ? storySettings : {},
  );

  return parsed.success ? parsed.data : storyProjectDraftSettingsSchema.parse({});
}

function assertStoryParametersAllowedForProject(
  parameters: StoryParameters,
  projectNsfw: boolean,
): void {
  if (projectNsfw) {
    return;
  }

  const forbiddenGenres = parameters.genres.filter((genre) => isStoryParameterGenreNsfw(genre));

  if (forbiddenGenres.length === 0) {
    return;
  }

  throw new RangeError(
    `18+ параметры доступны только для NSFW-проекта: ${forbiddenGenres.join(', ')}.`,
  );
}

function asSettingsRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function deleteExternalProjectResources(
  resources: ProjectDeletionTargets,
  dependencies: ProjectsServiceDependencies,
): Promise<void> {
  if (
    (resources.fileVectorIds.length > 0 || resources.memoryVectorIds.length > 0) &&
    dependencies.semanticIndex === undefined
  ) {
    throw new Error('Semantic index service is not configured.');
  }

  if (resources.fileStorageKeys.length > 0 && dependencies.fileVault === undefined) {
    throw new Error('File storage service is not configured.');
  }

  if (
    dependencies.semanticIndex !== undefined &&
    (resources.fileVectorIds.length > 0 ||
      resources.memoryVectorIds.length > 0 ||
      resources.storyEntityVectorIds.length > 0 ||
      resources.storyEventVectorIds.length > 0)
  ) {
    await dependencies.ensureSemanticCollections?.();
  }

  await dependencies.semanticIndex?.deleteByIds(
    qdrantCollections.knowledgeChunks,
    resources.fileVectorIds,
  );
  await dependencies.semanticIndex?.deleteByIds(
    qdrantCollections.memories,
    resources.memoryVectorIds,
  );
  await dependencies.semanticIndex?.deleteByIds(
    qdrantCollections.narrativeEntities,
    resources.storyEntityVectorIds,
  );
  await dependencies.semanticIndex?.deleteByIds(
    qdrantCollections.narrativeEvents,
    resources.storyEventVectorIds,
  );

  for (const storageKey of resources.fileStorageKeys) {
    await dependencies.fileVault?.delete(storageKey);
  }
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

type ChatModelSelectionInput = {
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
  readonly embeddingModelId?: string | null;
};

type ProjectModelSelectionInput = {
  readonly providerId: string | null;
  readonly chatModelId: string | null;
  readonly embeddingModelId: string | null;
  readonly rerankerModelId: string | null;
};

async function validateChatModelSelection(
  repositories: Repositories,
  input: ChatModelSelectionInput,
): Promise<Required<ChatModelSelectionInput>> {
  const providerId = input.providerId ?? null;
  const chatModelId = input.chatModelId ?? null;
  const embeddingModelId = input.embeddingModelId ?? null;

  if (!providerId) {
    if (chatModelId || embeddingModelId) {
      throw new RangeError('Сначала выберите провайдера.');
    }

    return { providerId, chatModelId, embeddingModelId };
  }

  const provider = (await repositories.providers.listProviders()).find(
    (candidate) => candidate.id === providerId,
  );
  if (!provider || !isDbTrue(provider.enabled)) {
    throw new RangeError('Выбранный провайдер недоступен.');
  }

  const providerModels = await repositories.providers.listModels(providerId);

  if (!chatModelId) {
    throw new RangeError('Выберите модель чата.');
  }

  if (chatModelId) {
    const chatModel = providerModels.find((model) => model.id === chatModelId);
    if (!chatModel || chatModel.model_type !== 'chat') {
      throw new RangeError('Выбранная модель чата недоступна для этого провайдера.');
    }
  }

  if (embeddingModelId) {
    const embeddingModel = providerModels.find((model) => model.id === embeddingModelId);
    if (
      !embeddingModel ||
      (embeddingModel.model_type !== 'embedding' && !isDbTrue(embeddingModel.supports_embeddings))
    ) {
      throw new RangeError('Выбранная embedding-модель не поддерживает embeddings.');
    }
  }

  return { providerId, chatModelId, embeddingModelId };
}

async function validateProjectModelSelection(
  repositories: Repositories,
  input: ProjectModelSelectionInput,
): Promise<ProjectModelSelectionInput> {
  const { providerId, chatModelId, embeddingModelId, rerankerModelId } = input;

  if (!providerId) {
    if (chatModelId || embeddingModelId || rerankerModelId) {
      throw new RangeError('Сначала выберите провайдера.');
    }

    return input;
  }

  const provider = await repositories.providers.getProvider(providerId);

  if (!provider || !isDbTrue(provider.enabled)) {
    throw new RangeError('Выбранный провайдер недоступен.');
  }

  const providerModels = await repositories.providers.listModels(providerId);

  if (chatModelId) {
    const chatModel = providerModels.find((model) => model.id === chatModelId);

    if (!chatModel || chatModel.model_type !== 'chat') {
      throw new RangeError('Выбранная модель чата недоступна для этого провайдера.');
    }
  }

  if (embeddingModelId) {
    const embeddingModel = providerModels.find((model) => model.id === embeddingModelId);

    if (
      !embeddingModel ||
      (embeddingModel.model_type !== 'embedding' && !isDbTrue(embeddingModel.supports_embeddings))
    ) {
      throw new RangeError('Выбранная embedding-модель недоступна для этого провайдера.');
    }
  }

  if (rerankerModelId) {
    const rerankerModel = providerModels.find((model) => model.id === rerankerModelId);

    if (!rerankerModel || !modelSupportsRerankerSelection(rerankerModel)) {
      throw new RangeError('Выбранная reranker-модель недоступна для этого провайдера.');
    }
  }

  return input;
}

function modelSupportsRerankerSelection(model: ProviderModelRow): boolean {
  return (
    model.model_type === 'reranker' ||
    (model.model_type === 'embedding' &&
      looksLikeRerankerModel(model.provider_model_id, model.display_name, model.name))
  );
}
