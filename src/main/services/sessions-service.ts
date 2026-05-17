import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapSession } from './mappers';

export type SessionsService = {
  list(input: IpcRequest<'sessions:list'>): Promise<IpcResponse<'sessions:list'>>;
  get(input: IpcRequest<'sessions:get'>): Promise<IpcResponse<'sessions:get'>>;
  create(input: IpcRequest<'sessions:create'>): Promise<IpcResponse<'sessions:create'>>;
};

export function createSessionsService(repositories: Repositories): SessionsService {
  return {
    async list(input) {
      const parsed = ipcContracts['sessions:list'].input.parse(input);

      return (await repositories.sessions.listSessions(parsed.projectId)).map(mapSession);
    },

    async get(input) {
      const parsed = ipcContracts['sessions:get'].input.parse(input);
      const session = await repositories.sessions.getSession(parsed.id);

      return session ? mapSession(session) : null;
    },

    async create(input) {
      const parsed = ipcContracts['sessions:create'].input.parse(input);

      return mapSession(
        await repositories.sessions.createSession({
          projectId: parsed.projectId,
          title: parsed.title,
          settings: parsed.settings,
        }),
      );
    },
  };
}
