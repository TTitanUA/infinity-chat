import type { ListActiveMemoryInput, Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapMemoryItem } from './mappers';

export type MemoryService = {
  listActive(input: IpcRequest<'memory:listActive'>): Promise<IpcResponse<'memory:listActive'>>;
  createManual(
    input: IpcRequest<'memory:createManual'>,
  ): Promise<IpcResponse<'memory:createManual'>>;
  listProjectMemory(
    input: IpcRequest<'memory:listProjectMemory'>,
  ): Promise<IpcResponse<'memory:listProjectMemory'>>;
  update(input: IpcRequest<'memory:update'>): Promise<IpcResponse<'memory:update'>>;
  delete(input: IpcRequest<'memory:delete'>): Promise<IpcResponse<'memory:delete'>>;
  listCandidates(
    input: IpcRequest<'memory:listCandidates'>,
  ): Promise<IpcResponse<'memory:listCandidates'>>;
  approveCandidate(
    input: IpcRequest<'memory:approveCandidate'>,
  ): Promise<IpcResponse<'memory:approveCandidate'>>;
  rejectCandidate(
    input: IpcRequest<'memory:rejectCandidate'>,
  ): Promise<IpcResponse<'memory:rejectCandidate'>>;
  extractCandidates(
    input: IpcRequest<'memory:extractCandidates'>,
  ): Promise<IpcResponse<'memory:extractCandidates'>>;
  listEvents(input: IpcRequest<'memory:listEvents'>): Promise<IpcResponse<'memory:listEvents'>>;
};

const memoryLifecycleNotImplementedMessage = 'Memory lifecycle API is not implemented yet.';

function throwMemoryLifecycleNotImplemented(): never {
  throw new Error(memoryLifecycleNotImplementedMessage);
}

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

    async listProjectMemory(input) {
      ipcContracts['memory:listProjectMemory'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async update(input) {
      ipcContracts['memory:update'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async delete(input) {
      ipcContracts['memory:delete'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async listCandidates(input) {
      ipcContracts['memory:listCandidates'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async approveCandidate(input) {
      ipcContracts['memory:approveCandidate'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async rejectCandidate(input) {
      ipcContracts['memory:rejectCandidate'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async extractCandidates(input) {
      ipcContracts['memory:extractCandidates'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },

    async listEvents(input) {
      ipcContracts['memory:listEvents'].input.parse(input);
      throwMemoryLifecycleNotImplemented();
    },
  };
}
