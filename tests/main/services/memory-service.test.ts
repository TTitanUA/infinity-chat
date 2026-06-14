// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { MemoryRepository } from '@main/db/repositories';
import type {
  BackgroundJobRow,
  MemoryCandidateRow,
  MemoryEventRow,
  MemoryItemRow,
} from '@main/db/schema';
import type { JournalService } from '@main/observability/journal-service';
import { createMemoryService, type MemoryIndexingAdapter } from '@main/services/memory-service';

const now = '2026-05-20T10:00:00.000Z';

function memoryItem(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: 'memory-1',
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'note',
    status: 'active',
    priority: 0,
    content: 'Memory content.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: null,
    metadata_json: {},
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function memoryCandidate(overrides: Partial<MemoryCandidateRow> = {}): MemoryCandidateRow {
  return {
    id: 'candidate-1',
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'preference',
    content: 'Candidate content.',
    confidence: 0.8,
    source_type: 'message',
    source_message_id: 'message-1',
    source_file_id: null,
    status: 'pending',
    metadata_json: {},
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function memoryEvent(overrides: Partial<MemoryEventRow> = {}): MemoryEventRow {
  return {
    id: `event-${overrides.event_type ?? 'memory.created'}`,
    memory_item_id: 'memory-1',
    project_id: 'project-1',
    session_id: null,
    event_type: 'memory.created',
    payload_json: {},
    created_at: now,
    ...overrides,
  };
}

function backgroundJob(overrides: Partial<BackgroundJobRow> = {}): BackgroundJobRow {
  return {
    id: 'job-1',
    type: 'memory.extract',
    status: 'queued',
    scope_type: 'session',
    project_id: 'project-1',
    session_id: 'session-1',
    file_id: null,
    progress: 0,
    user_status: 'Ищем кандидаты памяти',
    details_json: { limit: 12 },
    error_json: null,
    priority: 0,
    run_after: now,
    attempts: 0,
    max_attempts: 3,
    locked_by: null,
    locked_at: null,
    result_json: null,
    created_at: now,
    updated_at: now,
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}

function createMemoryRepositoryMock(): MemoryRepository {
  return {
    createMemoryItem: vi.fn(),
    createMemoryItemWithEvent: vi.fn(),
    addMemoryEvent: vi.fn(),
    createMemoryCandidate: vi.fn(),
    listActiveMemory: vi.fn(),
    listMemoryItemsForReindex: vi.fn(),
    getMemoryItem: vi.fn(),
    listMemoryItemsByIds: vi.fn(),
    listProjectMemory: vi.fn(),
    supersedeMemoryItems: vi.fn(),
    updateMemoryItem: vi.fn(),
    updateMemoryItemWithEvents: vi.fn(),
    softDeleteMemoryItem: vi.fn(),
    softDeleteMemoryItemWithEvent: vi.fn(),
    listCandidates: vi.fn(),
    approveCandidate: vi.fn(),
    rejectCandidate: vi.fn(),
    listEvents: vi.fn(),
  };
}

function createService(
  memory = createMemoryRepositoryMock(),
  memoryIndex?: MemoryIndexingAdapter,
  journal?: Pick<JournalService, 'record'>,
) {
  const projects = {
    withProjectIndexingLock: vi.fn(async (_projectId: string, operation: () => Promise<void>) =>
      operation(),
    ),
  };

  return {
    memory,
    projects,
    service: createMemoryService({ memory, projects } as never, {
      ...(memoryIndex ? { memoryIndex } : {}),
      ...(journal ? { journal } : {}),
    }),
  };
}

describe('memory service lifecycle', () => {
  it('creates manual memory, writes an audit event, and indexes the row', async () => {
    const item = memoryItem({ id: 'created-memory', content: 'Manual memory.' });
    const memoryIndex = { upsertItem: vi.fn(), deleteItem: vi.fn() };
    const { memory, projects, service } = createService(undefined, memoryIndex);
    vi.mocked(memory.createMemoryItemWithEvent).mockResolvedValue({
      memoryItem: item,
      event: memoryEvent({ event_type: 'memory.created' }),
    });

    const result = await service.createManual({
      scopeType: 'project',
      projectId: 'project-1',
      type: 'note',
      content: 'Manual memory.',
    });

    expect(result.id).toBe('created-memory');
    expect(memory.createMemoryItemWithEvent).toHaveBeenCalledWith(
      {
        scopeType: 'project',
        type: 'note',
        priority: 0,
        content: 'Manual memory.',
        sourceType: 'manual',
        pinned: false,
        projectId: 'project-1',
      },
      {
        eventType: 'memory.created',
      },
    );
    expect(memory.addMemoryEvent).not.toHaveBeenCalled();
    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'project-1',
      expect.any(Function),
    );
    expect(memoryIndex.upsertItem).toHaveBeenCalledWith(item);
  });

  it('skips project memory indexing when the project delete lock is unavailable', async () => {
    const item = memoryItem({ id: 'created-memory', content: 'Manual memory.' });
    const memoryIndex = { upsertItem: vi.fn(), deleteItem: vi.fn() };
    const { memory, projects, service } = createService(undefined, memoryIndex);
    vi.mocked(projects.withProjectIndexingLock).mockResolvedValueOnce(null);
    vi.mocked(memory.createMemoryItemWithEvent).mockResolvedValue({
      memoryItem: item,
      event: memoryEvent({ event_type: 'memory.created' }),
    });

    await expect(
      service.createManual({
        scopeType: 'project',
        projectId: 'project-1',
        type: 'note',
        content: 'Manual memory.',
      }),
    ).resolves.toMatchObject({ id: item.id });

    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'project-1',
      expect.any(Function),
    );
    expect(memoryIndex.upsertItem).not.toHaveBeenCalled();
  });

  it('does not persist a session id for project-scope manual memory', async () => {
    const item = memoryItem({ id: 'project-memory', session_id: null });
    const { memory, service } = createService();
    vi.mocked(memory.createMemoryItemWithEvent).mockResolvedValue({
      memoryItem: item,
      event: memoryEvent({ event_type: 'memory.created' }),
    });

    await service.createManual({
      scopeType: 'project',
      projectId: 'project-1',
      sessionId: 'session-1',
      type: 'note',
      content: 'Manual project memory.',
    });

    expect(memory.createMemoryItemWithEvent).toHaveBeenCalledWith(
      expect.not.objectContaining({ sessionId: 'session-1' }),
      { eventType: 'memory.created' },
    );
  });

  it('updates memory, writes update and pin audit events, and indexes active rows', async () => {
    const before = memoryItem({ pinned: false });
    const after = memoryItem({ content: 'Updated.', priority: 4, pinned: true });
    const memoryIndex = { upsertItem: vi.fn(), deleteItem: vi.fn() };
    const { memory, service } = createService(undefined, memoryIndex);
    vi.mocked(memory.getMemoryItem).mockResolvedValue(before);
    vi.mocked(memory.updateMemoryItemWithEvents).mockResolvedValue({
      memoryItem: after,
      events: [
        memoryEvent({ event_type: 'memory.updated' }),
        memoryEvent({ event_type: 'memory.pinned' }),
      ],
    });

    const result = await service.update({
      id: before.id,
      content: 'Updated.',
      priority: 4,
      pinned: true,
    });

    expect(result).toMatchObject({ id: before.id, content: 'Updated.', priority: 4, pinned: true });
    expect(memory.updateMemoryItemWithEvents).toHaveBeenCalledWith(
      {
        id: before.id,
        content: 'Updated.',
        priority: 4,
        pinned: true,
      },
      [
        {
          eventType: 'memory.updated',
          memoryItemId: before.id,
          payload: { memoryItemId: before.id },
        },
        {
          eventType: 'memory.pinned',
          memoryItemId: before.id,
          payload: { memoryItemId: before.id },
        },
      ],
    );
    expect(memory.addMemoryEvent).not.toHaveBeenCalled();
    expect(memoryIndex.upsertItem).toHaveBeenCalledWith(after);
  });

  it('soft deletes memory, writes an audit event, and deletes from the index', async () => {
    const deleted = memoryItem({ status: 'deleted', pinned: false });
    const memoryIndex = { upsertItem: vi.fn(), deleteItem: vi.fn() };
    const { memory, service } = createService(undefined, memoryIndex);
    vi.mocked(memory.softDeleteMemoryItemWithEvent).mockResolvedValue({
      memoryItem: deleted,
      event: memoryEvent({ event_type: 'memory.deleted' }),
    });

    const result = await service.delete({ id: deleted.id });

    expect(result.status).toBe('deleted');
    expect(memory.softDeleteMemoryItemWithEvent).toHaveBeenCalledWith(deleted.id, {
      eventType: 'memory.deleted',
      memoryItemId: deleted.id,
      payload: { memoryItemId: deleted.id },
    });
    expect(memory.addMemoryEvent).not.toHaveBeenCalled();
    expect(memoryIndex.deleteItem).toHaveBeenCalledWith(deleted.id);
  });

  it('approves a candidate, returns the canonical item, and indexes it', async () => {
    const candidate = memoryCandidate({ status: 'approved' });
    const item = memoryItem({ id: 'approved-memory', source_message_id: 'message-1' });
    const memoryIndex = { upsertItem: vi.fn(), deleteItem: vi.fn() };
    const { memory, service } = createService(undefined, memoryIndex);
    vi.mocked(memory.approveCandidate).mockResolvedValue({
      candidate,
      memoryItem: item,
      events: [memoryEvent({ event_type: 'memory.candidate.approved' }), memoryEvent()],
    });

    const result = await service.approveCandidate({ candidateId: candidate.id, priority: 2 });

    expect(result).toMatchObject({ id: item.id, sourceMessageId: 'message-1' });
    expect(memory.approveCandidate).toHaveBeenCalledWith({
      candidateId: candidate.id,
      priority: 2,
      pinned: false,
    });
    expect(memoryIndex.upsertItem).toHaveBeenCalledWith(item);
  });

  it('approves a candidate with edited review fields', async () => {
    const candidate = memoryCandidate({ status: 'edited' });
    const item = memoryItem({
      id: 'approved-memory',
      content: 'Edited candidate content.',
      pinned: true,
      priority: 6,
      source_message_id: 'message-1',
      type: 'rule',
    });
    const { memory, service } = createService();
    vi.mocked(memory.approveCandidate).mockResolvedValue({
      candidate,
      memoryItem: item,
      events: [memoryEvent({ event_type: 'memory.candidate.approved' }), memoryEvent()],
    });

    await expect(
      service.approveCandidate({
        candidateId: candidate.id,
        content: 'Edited candidate content.',
        type: 'rule',
        priority: 6,
        pinned: true,
      }),
    ).resolves.toMatchObject({
      id: item.id,
      content: 'Edited candidate content.',
      pinned: true,
      priority: 6,
      type: 'rule',
    });

    expect(memory.approveCandidate).toHaveBeenCalledWith({
      candidateId: candidate.id,
      content: 'Edited candidate content.',
      type: 'rule',
      priority: 6,
      pinned: true,
    });
  });

  it('redacts unsafe metadata from approved candidate memory item DTOs', async () => {
    const unsafeMetadata = {
      extractor: 'explicit-marker-v0',
      marker: 'Запомни',
      sourceRole: 'user',
      provider: 'internal-provider',
      apiKey: 'provider-secret',
      localPath: 'C:\\Users\\xttit\\vault\\secret.txt',
      normalizedContent: 'candidate content',
      qdrantPointId: 'point-1',
      nested: { token: 'nested-secret' },
      tags: ['secret-tag'],
      nothing: null,
    };
    const item = memoryItem({ id: 'approved-memory', metadata_json: unsafeMetadata });
    const { memory, service } = createService();
    vi.mocked(memory.approveCandidate).mockResolvedValue({
      candidate: memoryCandidate({ status: 'approved', metadata_json: unsafeMetadata }),
      memoryItem: item,
      events: [memoryEvent({ event_type: 'memory.candidate.approved' }), memoryEvent()],
    });

    const result = await service.approveCandidate({ candidateId: 'candidate-1' });

    expect(result.metadata).toEqual({
      extractor: 'explicit-marker-v0',
      marker: 'Запомни',
      sourceRole: 'user',
    });
    expect(JSON.stringify(result)).not.toContain('internal-provider');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
    expect(JSON.stringify(result)).not.toContain('localPath');
    expect(JSON.stringify(result)).not.toContain('normalized');
    expect(JSON.stringify(result)).not.toContain('point-1');
    expect(JSON.stringify(result)).not.toContain('nested-secret');
    expect(JSON.stringify(result)).not.toContain('secret-tag');
  });

  it('redacts unsafe metadata from existing project memory item DTOs', async () => {
    const unsafeMetadata = {
      extractor: 'explicit-marker-v0',
      marker: 'Запомни',
      sourceRole: 'assistant',
      rejectionReason: 'Дубль',
      provider: 'internal-provider',
      apiKey: 'provider-secret',
      localPath: 'C:\\Users\\xttit\\vault\\secret.txt',
      normalizedContent: 'normalized existing row',
      qdrantPointId: 'point-1',
      nested: { token: 'nested-secret' },
      tags: ['secret-tag'],
      nothing: null,
    };
    const { memory, service } = createService();
    vi.mocked(memory.listProjectMemory).mockResolvedValue([
      memoryItem({ id: 'existing-memory', metadata_json: unsafeMetadata }),
    ]);

    const result = await service.listProjectMemory({
      projectId: 'project-1',
      sessionId: 'session-1',
    });

    expect(result[0]?.metadata).toEqual({
      extractor: 'explicit-marker-v0',
      marker: 'Запомни',
      sourceRole: 'assistant',
      rejectionReason: 'Дубль',
    });
    expect(JSON.stringify(result)).not.toContain('internal-provider');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
    expect(JSON.stringify(result)).not.toContain('localPath');
    expect(JSON.stringify(result)).not.toContain('normalized');
    expect(JSON.stringify(result)).not.toContain('point-1');
    expect(JSON.stringify(result)).not.toContain('nested-secret');
    expect(JSON.stringify(result)).not.toContain('secret-tag');
  });

  it('forwards file listActive ownership fields and redacts returned metadata', async () => {
    const unsafeMetadata = {
      extractor: 'file-ingestion-chunk-v0',
      sourceRole: 'user',
      provider: 'internal-provider',
      apiKey: 'provider-secret',
      localPath: 'C:\\Users\\xttit\\vault\\secret.txt',
      normalizedContent: 'file memory',
      qdrantPointId: 'point-1',
      nested: { token: 'nested-secret' },
    };
    const { memory, service } = createService();
    vi.mocked(memory.listActiveMemory).mockResolvedValue([
      memoryItem({
        id: 'file-memory',
        scope_type: 'file',
        project_id: 'project-1',
        source_type: 'file',
        source_file_id: 'file-1',
        metadata_json: unsafeMetadata,
      }),
    ]);

    const result = await service.listActive({
      scopeType: 'file',
      projectId: 'project-1',
      sourceFileId: 'file-1',
    });

    expect(memory.listActiveMemory).toHaveBeenCalledWith({
      scopeType: 'file',
      projectId: 'project-1',
      sourceFileId: 'file-1',
    });
    expect(result[0]?.metadata).toEqual({
      extractor: 'file-ingestion-chunk-v0',
      sourceRole: 'user',
    });
    expect(JSON.stringify(result)).not.toContain('internal-provider');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
    expect(JSON.stringify(result)).not.toContain('localPath');
    expect(JSON.stringify(result)).not.toContain('normalized');
    expect(JSON.stringify(result)).not.toContain('point-1');
    expect(JSON.stringify(result)).not.toContain('nested-secret');
  });

  it('rejects file listActive requests without project ownership before repository access', async () => {
    const { memory, service } = createService();
    vi.mocked(memory.listActiveMemory).mockResolvedValue([]);

    await expect(service.listActive({ scopeType: 'file', sourceFileId: 'file-1' })).rejects.toThrow(
      /projectId/i,
    );
    expect(memory.listActiveMemory).not.toHaveBeenCalled();
  });

  it('rejects a candidate and returns the rejected candidate DTO', async () => {
    const rejected = memoryCandidate({
      status: 'rejected',
      metadata_json: { rejectionReason: 'Дубль' },
    });
    const { memory, service } = createService();
    vi.mocked(memory.rejectCandidate).mockResolvedValue({
      candidate: rejected,
      event: memoryEvent({ event_type: 'memory.candidate.rejected' }),
    });

    const result = await service.rejectCandidate({ candidateId: rejected.id, reason: 'Дубль' });

    expect(result).toMatchObject({
      id: rejected.id,
      status: 'rejected',
      metadata: { rejectionReason: 'Дубль' },
    });
  });

  it('passes reject reasons to the repository', async () => {
    const rejected = memoryCandidate({
      status: 'rejected',
      metadata_json: { rejectionReason: 'Неактуально' },
    });
    const { memory, service } = createService();
    vi.mocked(memory.rejectCandidate).mockResolvedValue({
      candidate: rejected,
      event: memoryEvent({ event_type: 'memory.candidate.rejected' }),
    });

    await service.rejectCandidate({ candidateId: rejected.id, reason: 'Неактуально' });

    expect(memory.rejectCandidate).toHaveBeenCalledWith({
      candidateId: rejected.id,
      reason: 'Неактуально',
    });
  });

  it('exposes only safe candidate metadata fields in listed candidate DTOs', async () => {
    const { memory, service } = createService();
    vi.mocked(memory.listCandidates).mockResolvedValue([
      memoryCandidate({
        metadata_json: {
          extractor: 'explicit-marker-v0',
          marker: 'Запомни',
          sourceRole: 'user',
          rejectionReason: 'Дубль',
          provider: 'internal-provider',
          apiKey: 'provider-secret',
          extractionKey: 'extractor:message-1:normalized',
          localPath: 'C:\\Users\\xttit\\vault\\secret.txt',
          normalizedContent: 'candidate content',
          qdrantPointId: 'point-1',
          nested: { token: 'nested-secret' },
        },
      }),
    ]);

    const result = await service.listCandidates({
      projectId: 'project-1',
      sessionId: 'session-1',
      status: 'pending',
    });

    expect(result[0]?.metadata).toEqual({
      extractor: 'explicit-marker-v0',
      marker: 'Запомни',
      sourceRole: 'user',
      rejectionReason: 'Дубль',
    });
    expect(JSON.stringify(result)).not.toContain('internal-provider');
    expect(JSON.stringify(result)).not.toContain('provider-secret');
    expect(JSON.stringify(result)).not.toContain('nested-secret');
    expect(JSON.stringify(result)).not.toContain('normalized');
    expect(JSON.stringify(result)).not.toContain('point-1');
  });

  it('enqueues memory extraction for project session scope', async () => {
    const job = backgroundJob();
    const enqueue = vi.fn().mockResolvedValue(job);
    const memory = createMemoryRepositoryMock();
    const service = createMemoryService({ memory } as never, { jobQueue: { enqueue } });

    const result = await service.extractCandidates({
      projectId: 'project-1',
      sessionId: 'session-1',
      limit: 12,
    });

    expect(enqueue).toHaveBeenCalledWith({
      type: 'memory.extract',
      scopeType: 'session',
      projectId: 'project-1',
      sessionId: 'session-1',
      userStatus: 'Ищем кандидаты памяти',
      details: { limit: 12 },
    });
    expect(result).toMatchObject({ id: job.id, type: 'memory.extract', details: { limit: 12 } });
  });

  it('enqueues manual summary refresh for project session scope', async () => {
    const job = backgroundJob({
      type: 'summary.refresh',
      user_status: 'Обновляем summary сессии',
      details_json: { trigger: 'manual', recentWindow: 12, limit: 80 },
    });
    const enqueue = vi.fn().mockResolvedValue(job);
    const memory = createMemoryRepositoryMock();
    const service = createMemoryService({ memory } as never, { jobQueue: { enqueue } });

    const result = await service.refreshSummary({
      projectId: 'project-1',
      sessionId: 'session-1',
      recentWindow: 12,
      limit: 80,
    });

    expect(enqueue).toHaveBeenCalledWith({
      type: 'summary.refresh',
      scopeType: 'session',
      projectId: 'project-1',
      sessionId: 'session-1',
      userStatus: 'Обновляем summary сессии',
      details: { trigger: 'manual', recentWindow: 12, limit: 80 },
    });
    expect(result).toMatchObject({
      id: job.id,
      type: 'summary.refresh',
      details: { trigger: 'manual', recentWindow: 12, limit: 80 },
    });
  });

  it('enqueues app-wide memory reindex from settings', async () => {
    const job = backgroundJob({
      type: 'memory.reindex',
      scope_type: 'app',
      project_id: null,
      session_id: null,
      user_status: 'Переиндексируем память',
      details_json: { trigger: 'settings' },
    });
    const enqueue = vi.fn().mockResolvedValue(job);
    const memory = createMemoryRepositoryMock();
    const service = createMemoryService({ memory } as never, { jobQueue: { enqueue } });

    const result = await service.reindex();

    expect(enqueue).toHaveBeenCalledWith({
      type: 'memory.reindex',
      scopeType: 'app',
      userStatus: 'Переиндексируем память',
      details: { trigger: 'settings' },
    });
    expect(result).toMatchObject({
      type: 'memory.reindex',
      scopeType: 'app',
      status: 'queued',
    });
  });

  it('does not fail create, update, delete, or approve when indexing fails', async () => {
    const item = memoryItem();
    const updated = memoryItem({ id: 'updated-memory' });
    const deleted = memoryItem({ id: 'deleted-memory', status: 'deleted' });
    const approved = memoryItem({ id: 'approved-memory' });
    const memoryIndex = {
      upsertItem: vi.fn().mockRejectedValue(new Error('index unavailable')),
      deleteItem: vi.fn().mockRejectedValue(new Error('index unavailable')),
    };
    const journal = { record: vi.fn().mockResolvedValue(null) };
    const { memory, service } = createService(undefined, memoryIndex, journal);
    vi.mocked(memory.createMemoryItemWithEvent).mockResolvedValue({
      memoryItem: item,
      event: memoryEvent({ event_type: 'memory.created' }),
    });
    vi.mocked(memory.getMemoryItem).mockResolvedValue(item);
    vi.mocked(memory.updateMemoryItemWithEvents).mockResolvedValue({
      memoryItem: updated,
      events: [memoryEvent({ event_type: 'memory.updated' })],
    });
    vi.mocked(memory.softDeleteMemoryItemWithEvent).mockResolvedValue({
      memoryItem: deleted,
      event: memoryEvent({ event_type: 'memory.deleted' }),
    });
    vi.mocked(memory.approveCandidate).mockResolvedValue({
      candidate: memoryCandidate({ status: 'approved' }),
      memoryItem: approved,
      events: [],
    });

    await expect(
      service.createManual({ scopeType: 'user', type: 'note', content: 'Manual memory.' }),
    ).resolves.toMatchObject({ id: item.id });
    await expect(service.update({ id: item.id, content: 'Updated.' })).resolves.toMatchObject({
      id: updated.id,
    });
    await expect(service.delete({ id: deleted.id })).resolves.toMatchObject({ id: deleted.id });
    await expect(service.approveCandidate({ candidateId: 'candidate-1' })).resolves.toMatchObject({
      id: approved.id,
    });
    expect(journal.record).toHaveBeenCalledTimes(4);
    expect(journal.record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        source: 'qdrant',
        area: 'memory',
        event: 'memory.semantic_indexing.failed',
        message: 'Memory semantic indexing failed.',
        projectId: item.project_id,
        sessionId: item.session_id,
        details: { operation: 'upsert', memoryItemId: item.id },
        error: expect.any(Error),
      }),
    );
    expect(journal.record).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { operation: 'delete', memoryItemId: deleted.id },
      }),
    );
  });

  it('does not index manual lifecycle rows when the transactional repository write fails', async () => {
    const memoryIndex = { upsertItem: vi.fn(), deleteItem: vi.fn() };
    const { memory, service } = createService(undefined, memoryIndex);
    vi.mocked(memory.createMemoryItemWithEvent).mockRejectedValue(new Error('audit failed'));

    await expect(
      service.createManual({ scopeType: 'user', type: 'note', content: 'Manual memory.' }),
    ).rejects.toThrow('audit failed');
    expect(memoryIndex.upsertItem).not.toHaveBeenCalled();
  });

  it('does not swallow manual lifecycle transactional failures', async () => {
    const { memory, service } = createService();
    vi.mocked(memory.createMemoryItemWithEvent).mockRejectedValue(new Error('audit failed'));

    await expect(
      service.createManual({ scopeType: 'user', type: 'note', content: 'Manual memory.' }),
    ).rejects.toThrow('audit failed');
  });

  it('throws when memory extraction queue dependency is unavailable', async () => {
    const { service } = createService();

    await expect(
      service.extractCandidates({ projectId: 'project-1', sessionId: 'session-1' }),
    ).rejects.toThrow('Memory extraction queue is unavailable.');
  });

  it('throws when summary refresh queue dependency is unavailable', async () => {
    const { service } = createService();

    await expect(
      service.refreshSummary({ projectId: 'project-1', sessionId: 'session-1' }),
    ).rejects.toThrow('Summary refresh queue is unavailable.');
  });

  it('throws when memory reindex queue dependency is unavailable', async () => {
    const { service } = createService();

    await expect(service.reindex()).rejects.toThrow(/Memory reindex queue is unavailable/i);
  });
});
