import type { ListActiveMemoryInput, Repositories } from '@main/db/repositories';
import type { MemoryItemRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { JournalService } from '@main/observability/journal-service';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapBackgroundJob, mapMemoryCandidate, mapMemoryEvent, mapMemoryItem } from './mappers';

export type MemoryIndexingAdapter = {
  readonly upsertItem: (item: MemoryItemRow) => Promise<void>;
  readonly deleteItem: (itemId: string) => Promise<void>;
};

export type MemoryServiceDependencies = {
  readonly jobQueue?: Pick<PostgresJobQueue, 'enqueue'>;
  readonly memoryIndex?: MemoryIndexingAdapter;
  readonly journal?: Pick<JournalService, 'record'>;
};

export type MemoryService = {
  listActive(input: IpcRequest<'memory:listActive'>): Promise<IpcResponse<'memory:listActive'>>;
  createManual(
    input: IpcRequest<'memory:createManual'>,
  ): Promise<IpcResponse<'memory:createManual'>>;
  listProjectMemory(
    input: IpcRequest<'memory:listProjectMemory'>,
  ): Promise<IpcResponse<'memory:listProjectMemory'>>;
  listItemHistory(
    input: IpcRequest<'memory:listItemHistory'>,
  ): Promise<IpcResponse<'memory:listItemHistory'>>;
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
  refreshSummary(
    input: IpcRequest<'memory:refreshSummary'>,
  ): Promise<IpcResponse<'memory:refreshSummary'>>;
  reindex(): Promise<IpcResponse<'memory:reindex'>>;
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

async function recordIndexingFailure(
  repositories: Repositories,
  operation: () => Promise<void>,
  context: {
    readonly operation: 'upsert' | 'delete';
    readonly item: MemoryItemRow;
  },
  journal?: Pick<JournalService, 'record'>,
): Promise<void> {
  try {
    if (context.item.project_id !== null) {
      await repositories.projects.withProjectIndexingLock(context.item.project_id, operation);

      return;
    }

    await operation();
  } catch (error) {
    if (journal === undefined) {
      return;
    }

    try {
      await journal.record({
        level: 'warn',
        source: 'qdrant',
        area: 'memory',
        event: 'memory.semantic_indexing.failed',
        message: 'Memory semantic indexing failed.',
        projectId: context.item.project_id,
        sessionId: context.item.session_id,
        details: {
          operation: context.operation,
          memoryItemId: context.item.id,
        },
        error,
      });
    } catch (journalError: unknown) {
      console.warn('Journal record failed.', journalError);
    }
  }
}

function eventPayload(memoryItemId: string): { readonly memoryItemId: string } {
  return { memoryItemId };
}

export function createMemoryService(
  repositories: Repositories,
  dependencies: MemoryServiceDependencies = {},
): MemoryService {
  const { jobQueue, memoryIndex, journal } = dependencies;

  return {
    async listActive(input) {
      const parsed = ipcContracts['memory:listActive'].input.parse(input);

      return (await repositories.memory.listActiveMemory(toRepositoryListInput(parsed))).map(
        mapMemoryItem,
      );
    },

    async createManual(input) {
      const parsed = ipcContracts['memory:createManual'].input.parse(input);

      const created = await repositories.memory.createMemoryItemWithEvent(
        {
          scopeType: parsed.scopeType,
          type: parsed.type,
          priority: parsed.priority,
          content: parsed.content,
          sourceType: 'manual',
          pinned: parsed.pinned,
          ...(parsed.projectId !== undefined ? { projectId: parsed.projectId } : {}),
          ...(parsed.scopeType === 'session' && parsed.sessionId !== undefined
            ? { sessionId: parsed.sessionId }
            : {}),
          ...(parsed.sourceFileId !== undefined ? { sourceFileId: parsed.sourceFileId } : {}),
          ...(parsed.confidence !== undefined ? { confidence: parsed.confidence } : {}),
          ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
        },
        {
          eventType: 'memory.created',
        },
      );
      const item = created.memoryItem;

      if (memoryIndex !== undefined) {
        await recordIndexingFailure(
          repositories,
          () => memoryIndex.upsertItem(item),
          { operation: 'upsert', item },
          journal,
        );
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

    async listItemHistory(input) {
      const parsed = ipcContracts['memory:listItemHistory'].input.parse(input);

      return (
        await repositories.memory.listMemoryItemHistory({
          projectId: parsed.projectId,
          memoryItemId: parsed.memoryItemId,
        })
      ).map(mapMemoryItem);
    },

    async update(input) {
      const parsed = ipcContracts['memory:update'].input.parse(input);
      const before = await repositories.memory.getMemoryItem(parsed.id);
      const events = [
        {
          eventType: 'memory.updated',
          memoryItemId: parsed.id,
          payload: eventPayload(parsed.id),
        },
      ];

      if (before !== null && parsed.pinned !== undefined && before.pinned !== parsed.pinned) {
        events.push({
          eventType: parsed.pinned ? 'memory.pinned' : 'memory.unpinned',
          memoryItemId: parsed.id,
          payload: eventPayload(parsed.id),
        });
      }

      const updatedResult = await repositories.memory.updateMemoryItemWithEvents(
        {
          id: parsed.id,
          ...(parsed.type !== undefined ? { type: parsed.type } : {}),
          ...(parsed.content !== undefined ? { content: parsed.content } : {}),
          ...(parsed.priority !== undefined ? { priority: parsed.priority } : {}),
          ...(parsed.pinned !== undefined ? { pinned: parsed.pinned } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
          ...(parsed.reachJson !== undefined ? { reach: parsed.reachJson } : {}),
        },
        events,
      );
      const updated = updatedResult.memoryItem;

      if (memoryIndex !== undefined) {
        if (updated.status === 'active') {
          await recordIndexingFailure(
            repositories,
            () => memoryIndex.upsertItem(updated),
            { operation: 'upsert', item: updated },
            journal,
          );
        } else {
          await recordIndexingFailure(
            repositories,
            () => memoryIndex.deleteItem(updated.id),
            { operation: 'delete', item: updated },
            journal,
          );
        }
      }

      return mapMemoryItem(updated);
    },

    async delete(input) {
      const parsed = ipcContracts['memory:delete'].input.parse(input);
      const deletedResult = await repositories.memory.softDeleteMemoryItemWithEvent(parsed.id, {
        eventType: 'memory.deleted',
        memoryItemId: parsed.id,
        payload: eventPayload(parsed.id),
      });
      const deleted = deletedResult.memoryItem;

      if (memoryIndex !== undefined) {
        await recordIndexingFailure(
          repositories,
          () => memoryIndex.deleteItem(deleted.id),
          { operation: 'delete', item: deleted },
          journal,
        );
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
        await recordIndexingFailure(
          repositories,
          () => memoryIndex.upsertItem(approved.memoryItem),
          { operation: 'upsert', item: approved.memoryItem },
          journal,
        );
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

    async refreshSummary(input) {
      const parsed = ipcContracts['memory:refreshSummary'].input.parse(input);

      if (jobQueue === undefined) {
        throw new Error('Summary refresh queue is unavailable.');
      }

      return mapBackgroundJob(
        await jobQueue.enqueue({
          type: 'summary.refresh',
          scopeType: 'session',
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          userStatus: 'Обновляем summary сессии',
          details: {
            trigger: 'manual',
            recentWindow: parsed.recentWindow,
            limit: parsed.limit,
          },
        }),
      );
    },

    async reindex() {
      if (jobQueue === undefined) {
        throw new Error('Memory reindex queue is unavailable.');
      }

      return mapBackgroundJob(
        await jobQueue.enqueue({
          type: 'memory.reindex',
          scopeType: 'app',
          userStatus: 'Переиндексируем память',
          details: { trigger: 'settings' },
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
