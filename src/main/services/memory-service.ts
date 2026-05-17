import type { ListActiveMemoryInput, Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapMemoryItem } from './mappers';

export type MemoryService = {
  listActive(input: IpcRequest<'memory:listActive'>): Promise<IpcResponse<'memory:listActive'>>;
  createManual(
    input: IpcRequest<'memory:createManual'>,
  ): Promise<IpcResponse<'memory:createManual'>>;
};

function toRepositoryListInput(input: IpcRequest<'memory:listActive'>): ListActiveMemoryInput {
  return {
    scopeType: input.scopeType,
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    ...(input.sourceFileId !== undefined ? { sourceFileId: input.sourceFileId } : {}),
  };
}

export function createMemoryService(repositories: Repositories): MemoryService {
  return {
    async listActive(input) {
      const parsed = ipcContracts['memory:listActive'].input.parse(input);

      return (await repositories.memory.listActiveMemory(toRepositoryListInput(parsed))).map(
        mapMemoryItem,
      );
    },

    async createManual(input) {
      const parsed = ipcContracts['memory:createManual'].input.parse(input);

      return mapMemoryItem(
        await repositories.memory.createMemoryItem({
          scopeType: parsed.scopeType,
          type: parsed.type,
          priority: parsed.priority,
          content: parsed.content,
          sourceType: 'manual',
          pinned: parsed.pinned,
          ...(parsed.projectId !== undefined ? { projectId: parsed.projectId } : {}),
          ...(parsed.sessionId !== undefined ? { sessionId: parsed.sessionId } : {}),
          ...(parsed.sourceFileId !== undefined ? { sourceFileId: parsed.sourceFileId } : {}),
          ...(parsed.confidence !== undefined ? { confidence: parsed.confidence } : {}),
          ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
        }),
      );
    },
  };
}
