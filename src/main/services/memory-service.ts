import type { ListActiveMemoryInput, Repositories } from '@main/db/repositories';
import type { MemoryItemRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapBackgroundJob, mapMemoryCandidate, mapMemoryEvent, mapMemoryItem } from './mappers';

export type MemoryIndexingAdapter = {
  readonly upsertItem: (item: MemoryItemRow) => Promise<void>;
  readonly deleteItem: (itemId: string) => Promise<void>;
};

export type MemoryServiceDependencies = {
  readonly jobQueue?: Pick<PostgresJobQueue, 'enqueue'>;
  readonly memoryIndex?: MemoryIndexingAdapter;
};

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

function toRepositoryListInput(input: IpcRequest<'memory:listActive'>): ListActiveMemoryInput {
  return {
    scopeType: input.scopeType,
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    ...(input.sourceFileId !== undefined ? { sourceFileId: input.sourceFileId } : {}),
  };
}

async function ignoreIndexingFailure(operation: Promise<void>): Promise<void> {
  try {
    await operation;
  } catch {
    // Stage 3 keeps semantic indexing best-effort while Task 4 wires the real indexer.
  }
}

function eventPayload(memoryItemId: string): { readonly memoryItemId: string } {
  return { memoryItemId };
}

export function createMemoryService(
  repositories: Repositories,
  dependencies: MemoryServiceDependencies = {},
): MemoryService {
  const { jobQueue, memoryIndex } = dependencies;

  return {
    async listActive(input) {
      const parsed = ipcContracts['memory:listActive'].input.parse(input);

      return (await repositories.memory.listActiveMemory(toRepositoryListInput(parsed))).map(
        mapMemoryItem,
      );
    },

    async createManual(input) {
      const parsed = ipcContracts['memory:createManual'].input.parse(input);

      const item = await repositories.memory.createMemoryItem({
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
      });

      await repositories.memory.addMemoryEvent({
        eventType: 'memory.created',
        memoryItemId: item.id,
        projectId: item.project_id,
        sessionId: item.session_id,
        payload: eventPayload(item.id),
      });

      // Manual item lifecycle writes stay explicit in Stage 3. Event insertion failures are
      // intentionally allowed to abort the user operation; candidate approval remains the atomic
      // repository transaction because it mutates candidate status and creates an item together.
      if (memoryIndex !== undefined) {
        await ignoreIndexingFailure(memoryIndex.upsertItem(item));
      }

      return mapMemoryItem(item);
    },

    async listProjectMemory(input) {
      const parsed = ipcContracts['memory:listProjectMemory'].input.parse(input);

      return (
        await repositories.memory.listProjectMemory({
          projectId: parsed.projectId,
          includeArchived: parsed.includeArchived,
          ...(parsed.sessionId !== undefined ? { sessionId: parsed.sessionId } : {}),
        })
      ).map(mapMemoryItem);
    },

    async update(input) {
      const parsed = ipcContracts['memory:update'].input.parse(input);
      const before = await repositories.memory.getMemoryItem(parsed.id);
      const updated = await repositories.memory.updateMemoryItem({
        id: parsed.id,
        ...(parsed.type !== undefined ? { type: parsed.type } : {}),
        ...(parsed.content !== undefined ? { content: parsed.content } : {}),
        ...(parsed.priority !== undefined ? { priority: parsed.priority } : {}),
        ...(parsed.pinned !== undefined ? { pinned: parsed.pinned } : {}),
        ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
      });

      await repositories.memory.addMemoryEvent({
        eventType: 'memory.updated',
        memoryItemId: updated.id,
        projectId: updated.project_id,
        sessionId: updated.session_id,
        payload: eventPayload(updated.id),
      });

      if (before !== null && before.pinned !== updated.pinned) {
        await repositories.memory.addMemoryEvent({
          eventType: updated.pinned ? 'memory.pinned' : 'memory.unpinned',
          memoryItemId: updated.id,
          projectId: updated.project_id,
          sessionId: updated.session_id,
          payload: eventPayload(updated.id),
        });
      }

      if (memoryIndex !== undefined) {
        if (updated.status === 'active') {
          await ignoreIndexingFailure(memoryIndex.upsertItem(updated));
        } else {
          await ignoreIndexingFailure(memoryIndex.deleteItem(updated.id));
        }
      }

      return mapMemoryItem(updated);
    },

    async delete(input) {
      const parsed = ipcContracts['memory:delete'].input.parse(input);
      const deleted = await repositories.memory.softDeleteMemoryItem(parsed.id);

      await repositories.memory.addMemoryEvent({
        eventType: 'memory.deleted',
        memoryItemId: deleted.id,
        projectId: deleted.project_id,
        sessionId: deleted.session_id,
        payload: eventPayload(deleted.id),
      });

      if (memoryIndex !== undefined) {
        await ignoreIndexingFailure(memoryIndex.deleteItem(deleted.id));
      }

      return mapMemoryItem(deleted);
    },

    async listCandidates(input) {
      const parsed = ipcContracts['memory:listCandidates'].input.parse(input);

      return (
        await repositories.memory.listCandidates({
          projectId: parsed.projectId,
          status: parsed.status,
          ...(parsed.sessionId !== undefined ? { sessionId: parsed.sessionId } : {}),
        })
      ).map(mapMemoryCandidate);
    },

    async approveCandidate(input) {
      const parsed = ipcContracts['memory:approveCandidate'].input.parse(input);
      const approved = await repositories.memory.approveCandidate({
        candidateId: parsed.candidateId,
        priority: parsed.priority,
        pinned: parsed.pinned,
        ...(parsed.content !== undefined ? { content: parsed.content } : {}),
        ...(parsed.type !== undefined ? { type: parsed.type } : {}),
      });

      if (memoryIndex !== undefined) {
        await ignoreIndexingFailure(memoryIndex.upsertItem(approved.memoryItem));
      }

      return mapMemoryItem(approved.memoryItem);
    },

    async rejectCandidate(input) {
      const parsed = ipcContracts['memory:rejectCandidate'].input.parse(input);
      const rejected = await repositories.memory.rejectCandidate({
        candidateId: parsed.candidateId,
        ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
      });

      return mapMemoryCandidate(rejected.candidate);
    },

    async extractCandidates(input) {
      const parsed = ipcContracts['memory:extractCandidates'].input.parse(input);

      if (jobQueue === undefined) {
        throw new Error('Memory extraction queue is unavailable.');
      }

      return mapBackgroundJob(
        await jobQueue.enqueue({
          type: 'memory.extract',
          scopeType: 'session',
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          userStatus: 'Ищем кандидаты памяти',
          details: { limit: parsed.limit },
        }),
      );
    },

    async listEvents(input) {
      const parsed = ipcContracts['memory:listEvents'].input.parse(input);

      return (
        await repositories.memory.listEvents({
          limit: parsed.limit,
          ...(parsed.projectId !== undefined ? { projectId: parsed.projectId } : {}),
          ...(parsed.sessionId !== undefined ? { sessionId: parsed.sessionId } : {}),
          ...(parsed.memoryItemId !== undefined ? { memoryItemId: parsed.memoryItemId } : {}),
        })
      ).map(mapMemoryEvent);
    },
  };
}
