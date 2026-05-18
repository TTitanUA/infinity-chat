import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapProject, mapSession } from './mappers';

const DEFAULT_CHAT_SESSION_TITLE = 'Основная сессия';

export type ProjectsService = {
  list(): Promise<IpcResponse<'projects:list'>>;
  get(input: IpcRequest<'projects:get'>): Promise<IpcResponse<'projects:get'>>;
  create(input: IpcRequest<'projects:create'>): Promise<IpcResponse<'projects:create'>>;
  createChat(
    input: IpcRequest<'projects:createChat'>,
  ): Promise<IpcResponse<'projects:createChat'>>;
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
      const project = await repositories.projects.createProject({
        title: parsed.title,
        type: 'chat',
        language: parsed.language,
        nsfw: parsed.nsfw,
        tags: parsed.tags,
        providerId: parsed.providerId ?? null,
        chatModelId: parsed.chatModelId ?? null,
        embeddingModelId: parsed.embeddingModelId ?? null,
        settings: {
          chat: {
            filesEnabled: parsed.settings.filesEnabled,
            memoryEnabled: parsed.settings.memoryEnabled,
          },
          createdBy: 'stage-5-create-project-wizard',
          settingsVersion: 1,
        },
      });
      const defaultSession = await repositories.sessions.createSession({
        projectId: project.id,
        title: DEFAULT_CHAT_SESSION_TITLE,
        settings: {
          createdBy: 'stage-5-create-project-wizard',
          default: true,
          settingsVersion: 1,
        },
      });
      await repositories.projects.markOpened(project.id);

      const openedProject = await repositories.projects.getProject(project.id);
      if (!openedProject) {
        throw new Error(`Created project ${project.id} was not found after opening`);
      }

      return {
        project: mapProject(openedProject),
        defaultSession: mapSession(defaultSession),
      };
    },
  };
}
