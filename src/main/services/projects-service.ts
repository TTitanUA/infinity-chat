import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapProject } from './mappers';

export type ProjectsService = {
  list(): Promise<IpcResponse<'projects:list'>>;
  get(input: IpcRequest<'projects:get'>): Promise<IpcResponse<'projects:get'>>;
  create(input: IpcRequest<'projects:create'>): Promise<IpcResponse<'projects:create'>>;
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
  };
}
