import type { Repositories } from '@main/db/repositories';
import { mergeSessionSettings } from '@main/projects/session-configuration';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapSession } from './mappers';

export type SessionsService = {
  list(input: IpcRequest<'sessions:list'>): Promise<IpcResponse<'sessions:list'>>;
  get(input: IpcRequest<'sessions:get'>): Promise<IpcResponse<'sessions:get'>>;
  create(input: IpcRequest<'sessions:create'>): Promise<IpcResponse<'sessions:create'>>;
  update(input: IpcRequest<'sessions:update'>): Promise<IpcResponse<'sessions:update'>>;
  delete(input: IpcRequest<'sessions:delete'>): Promise<IpcResponse<'sessions:delete'>>;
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

    async update(input) {
      const parsed = ipcContracts['sessions:update'].input.parse(input);
      const session = await repositories.sessions.getSession(parsed.id);

      if (!session) {
        throw new RangeError('Сессия недоступна.');
      }

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          ...(parsed.settings !== undefined
            ? { settings: mergeSessionSettings(session.settings_json, parsed.settings) }
            : {}),
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        }),
      );
    },

    async delete(input) {
      const parsed = ipcContracts['sessions:delete'].input.parse(input);
      const deleted = await repositories.sessions.deleteSession(parsed.id);

      if (!deleted) {
        throw new RangeError('Сессия недоступна.');
      }

      return {
        id: deleted.id,
        projectId: deleted.project_id,
      };
    },
  };
}
