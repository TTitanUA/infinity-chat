import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapProject, mapSession } from './mappers';

const DEFAULT_CHAT_SESSION_TITLE = 'Основная сессия';

export type ProjectsService = {
  list(): Promise<IpcResponse<'projects:list'>>;
  get(input: IpcRequest<'projects:get'>): Promise<IpcResponse<'projects:get'>>;
  create(input: IpcRequest<'projects:create'>): Promise<IpcResponse<'projects:create'>>;
  createChat(input: IpcRequest<'projects:createChat'>): Promise<IpcResponse<'projects:createChat'>>;
};

export function createProjectsService(repositories: Repositories): ProjectsService {
  return {
    async list() {
      return (await repositories.projects.listProjects()).map(mapProject);
    },

    async get(input) {
      const parsed = ipcContracts['projects:get'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.id);

      return project ? mapProject(project) : null;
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
  };
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

type ChatModelSelectionInput = {
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
  readonly embeddingModelId?: string | null;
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
