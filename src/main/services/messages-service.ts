import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapMessage } from './mappers';

export type MessagesService = {
  listRecent(
    input: IpcRequest<'messages:listRecent'>,
  ): Promise<IpcResponse<'messages:listRecent'>>;
  listPage(input: IpcRequest<'messages:listPage'>): Promise<IpcResponse<'messages:listPage'>>;
  getAround(
    input: IpcRequest<'messages:getAround'>,
  ): Promise<IpcResponse<'messages:getAround'>>;
  search(input: IpcRequest<'messages:search'>): Promise<IpcResponse<'messages:search'>>;
  append(input: IpcRequest<'messages:append'>): Promise<IpcResponse<'messages:append'>>;
  update(input: IpcRequest<'messages:update'>): Promise<IpcResponse<'messages:update'>>;
  delete(input: IpcRequest<'messages:delete'>): Promise<IpcResponse<'messages:delete'>>;
  deleteAfter(
    input: IpcRequest<'messages:deleteAfter'>,
  ): Promise<IpcResponse<'messages:deleteAfter'>>;
};

export function createMessagesService(repositories: Repositories): MessagesService {
  return {
    async listRecent(input) {
      const parsed = ipcContracts['messages:listRecent'].input.parse(input);

      return (await repositories.messages.listRecentMessages(parsed.sessionId, parsed.limit)).map(
        mapMessage,
      );
    },

    async listPage(input) {
      const parsed = ipcContracts['messages:listPage'].input.parse(input);
      const page = await repositories.messages.listMessagePage({
        sessionId: parsed.sessionId,
        ...(parsed.beforeOrderIndex !== undefined
          ? { beforeOrderIndex: parsed.beforeOrderIndex }
          : {}),
        limit: parsed.limit,
      });

      return mapMessagePage(page);
    },

    async getAround(input) {
      const parsed = ipcContracts['messages:getAround'].input.parse(input);
      const page = await repositories.messages.getMessagesAround({
        messageId: parsed.messageId,
        beforeLimit: parsed.beforeLimit,
        afterLimit: parsed.afterLimit,
      });

      return mapMessagePage(page);
    },

    async search(input) {
      const parsed = ipcContracts['messages:search'].input.parse(input);
      const results = await repositories.messages.searchMessages({
        query: parsed.query,
        ...(parsed.projectId !== undefined ? { projectId: parsed.projectId } : {}),
        ...(parsed.sessionId !== undefined ? { sessionId: parsed.sessionId } : {}),
        ...(parsed.role !== undefined ? { role: parsed.role } : {}),
        limit: parsed.limit,
        contextLimit: parsed.contextLimit,
      });

      return results.map((result) => ({
        message: mapMessage(result.message),
        rank: result.rank,
        snippet: result.snippet,
        contextBefore: result.contextBefore.map(mapMessage),
        contextAfter: result.contextAfter.map(mapMessage),
      }));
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

    async update(input) {
      const parsed = ipcContracts['messages:update'].input.parse(input);
      const message = await repositories.messages.updateMessageContent({
        id: parsed.id,
        sessionId: parsed.sessionId,
        content: parsed.content,
        tokenCount: null,
      });

      if (message === null) {
        throw new RangeError('Сообщение недоступно.');
      }

      return mapMessage(message);
    },

    async delete(input) {
      const parsed = ipcContracts['messages:delete'].input.parse(input);
      const message = await repositories.messages.deleteMessage({
        id: parsed.id,
        sessionId: parsed.sessionId,
      });

      if (message === null) {
        throw new RangeError('Сообщение недоступно.');
      }

      return {
        id: message.id,
        sessionId: message.session_id,
      };
    },

    async deleteAfter(input) {
      const parsed = ipcContracts['messages:deleteAfter'].input.parse(input);
      const deletedCount = await repositories.messages.deleteMessagesAfter({
        sessionId: parsed.sessionId,
        messageId: parsed.messageId,
      });

      return {
        sessionId: parsed.sessionId,
        deletedCount,
      };
    },
  };
}

type MessagePage = Awaited<ReturnType<Repositories['messages']['listMessagePage']>>;

function mapMessagePage(page: MessagePage): IpcResponse<'messages:listPage'> {
  return {
    messages: page.messages.map(mapMessage),
    pageInfo: page.pageInfo,
  };
}
