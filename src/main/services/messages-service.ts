import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapMessage } from './mappers';

export type MessagesService = {
  listRecent(
    input: IpcRequest<'messages:listRecent'>,
  ): Promise<IpcResponse<'messages:listRecent'>>;
  append(input: IpcRequest<'messages:append'>): Promise<IpcResponse<'messages:append'>>;
};

export function createMessagesService(repositories: Repositories): MessagesService {
  return {
    async listRecent(input) {
      const parsed = ipcContracts['messages:listRecent'].input.parse(input);

      return (await repositories.messages.listRecentMessages(parsed.sessionId, parsed.limit)).map(
        mapMessage,
      );
    },

    async append(input) {
      const parsed = ipcContracts['messages:append'].input.parse(input);

      return mapMessage(
        await repositories.messages.appendMessage({
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          role: parsed.role,
          content: parsed.content,
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
          ...(parsed.tokenCount !== undefined ? { tokenCount: parsed.tokenCount } : {}),
        }),
      );
    },
  };
}
