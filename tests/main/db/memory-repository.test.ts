// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import { createPostgresTestDb } from './postgres-test-db';

async function createMigratedRepositories() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);

  return {
    db,
    repos: createRepositories(db),
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

describe('memory repository lifecycle', () => {
  it('approves a pending candidate into a memory item and audit events', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Memory Approval Project',
        type: 'chat',
        tags: [],
      });
      const defaultSession = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });
      const message = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: defaultSession.id,
        role: 'user',
        content: 'Отвечай кратко.',
      });
      const candidate = await repos.memory.createMemoryCandidate({
        scopeType: 'project',
        projectId: project.id,
        sessionId: defaultSession.id,
        type: 'preference',
        content: 'Пользователь предпочитает краткие ответы.',
        confidence: 0.92,
        sourceType: 'message',
        sourceMessageId: message.id,
      });

      const approved = await repos.memory.approveCandidate({
        candidateId: candidate.id,
        priority: 3,
        pinned: true,
      });

      expect(approved.memoryItem).toMatchObject({
        project_id: project.id,
        session_id: defaultSession.id,
        type: 'preference',
        content: 'Пользователь предпочитает краткие ответы.',
        source_message_id: message.id,
        priority: 3,
        pinned: true,
      });
      expect(approved.candidate.status).toBe('approved');
      expect(approved.events.map((event) => event.event_type)).toEqual([
        'memory.candidate.approved',
        'memory.created',
      ]);
      expect(approved.events[0]?.payload_json).toEqual({
        candidateId: candidate.id,
        edited: false,
        memoryItemId: approved.memoryItem.id,
      });
      expect(approved.events[1]?.payload_json).toEqual({
        source: 'candidate',
        candidateId: candidate.id,
        memoryItemId: approved.memoryItem.id,
      });
    } finally {
      await cleanup();
    }
  });

  it('marks edited candidate approvals and records edited audit payload', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Edited Candidate Approval Project',
        type: 'chat',
        tags: [],
      });
      const candidate = await repos.memory.createMemoryCandidate({
        scopeType: 'project',
        projectId: project.id,
        type: 'note',
        content: 'Draft candidate.',
      });

      const approved = await repos.memory.approveCandidate({
        candidateId: candidate.id,
        content: 'Edited candidate.',
        type: 'fact',
      });

      expect(approved.candidate.status).toBe('edited');
      expect(approved.memoryItem).toMatchObject({
        type: 'fact',
        content: 'Edited candidate.',
      });
      expect(approved.events[0]?.payload_json).toMatchObject({
        candidateId: candidate.id,
        edited: true,
      });
      expect(approved.events[1]?.payload_json).toMatchObject({
        source: 'candidate',
        candidateId: candidate.id,
      });
    } finally {
      await cleanup();
    }
  });

  it('rejects approving a legacy user candidate that carries project refs', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Invalid Approval User Candidate Project',
        type: 'chat',
        tags: [],
      });
      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_candidates')
        .values({
          id: 'legacy-user-candidate-with-project',
          scope_type: 'user',
          project_id: project.id,
          session_id: null,
          type: 'note',
          content: 'Invalid global user candidate.',
          confidence: null,
          source_type: 'message',
          source_message_id: null,
          source_file_id: null,
          status: 'pending',
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();

      await expect(
        repos.memory.approveCandidate({ candidateId: 'legacy-user-candidate-with-project' }),
      ).rejects.toThrow(/global/i);

      const candidate = await db
        .selectFrom('memory_candidates')
        .selectAll()
        .where('id', '=', 'legacy-user-candidate-with-project')
        .executeTakeFirstOrThrow();
      const memoryItems = await db
        .selectFrom('memory_items')
        .selectAll()
        .where('content', '=', 'Invalid global user candidate.')
        .execute();

      expect(candidate.status).toBe('pending');
      expect(memoryItems).toHaveLength(0);
    } finally {
      await cleanup();
    }
  });

  it('rejects approving a legacy file candidate without projectId', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Invalid Approval File Candidate Project',
        type: 'chat',
        tags: [],
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'legacy-file-candidate.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\legacy-file-candidate.md',
        sha256: 'legacy-file-candidate',
        sizeBytes: 1,
      });
      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_candidates')
        .values({
          id: 'legacy-file-candidate-without-project',
          scope_type: 'file',
          project_id: null,
          session_id: null,
          type: 'fact',
          content: 'Invalid file candidate without project.',
          confidence: null,
          source_type: 'file',
          source_message_id: null,
          source_file_id: file.id,
          status: 'pending',
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();

      await expect(
        repos.memory.approveCandidate({ candidateId: 'legacy-file-candidate-without-project' }),
      ).rejects.toThrow(/projectId/i);

      const candidate = await db
        .selectFrom('memory_candidates')
        .selectAll()
        .where('id', '=', 'legacy-file-candidate-without-project')
        .executeTakeFirstOrThrow();
      const memoryItems = await db
        .selectFrom('memory_items')
        .selectAll()
        .where('content', '=', 'Invalid file candidate without project.')
        .execute();

      expect(candidate.status).toBe('pending');
      expect(memoryItems).toHaveLength(0);
    } finally {
      await cleanup();
    }
  });

  it('rejects storing a file candidate whose project does not own the source file', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Invalid Approval File Owner Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Invalid Approval File Owner Project B',
        type: 'chat',
        tags: [],
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'project-b-file-candidate.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\project-b-file-candidate.md',
        sha256: 'project-b-file-candidate',
        sizeBytes: 1,
      });
      const timestamp = '2099-05-20T12:00:00.000Z';
      await expect(
        db
          .insertInto('memory_candidates')
          .values({
            id: 'legacy-file-candidate-wrong-project',
            scope_type: 'file',
            project_id: projectA.id,
            session_id: null,
            type: 'fact',
            content: 'Invalid file candidate with wrong project.',
            confidence: null,
            source_type: 'file',
            source_message_id: null,
            source_file_id: fileB.id,
            status: 'pending',
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          })
          .execute(),
      ).rejects.toThrow(/project mismatch/i);

      const candidates = await db
        .selectFrom('memory_candidates')
        .selectAll()
        .where('id', '=', 'legacy-file-candidate-wrong-project')
        .execute();
      const memoryItems = await db
        .selectFrom('memory_items')
        .selectAll()
        .where('content', '=', 'Invalid file candidate with wrong project.')
        .execute();

      expect(candidates).toHaveLength(0);
      expect(memoryItems).toHaveLength(0);
    } finally {
      await cleanup();
    }
  });

  it('updates only provided memory item fields and refreshes updated_at', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const item = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'note',
        priority: 1,
        content: 'Original memory.',
        pinned: false,
        metadata: { kept: true },
      });

      const updated = await repos.memory.updateMemoryItem({
        id: item.id,
        content: 'Updated memory.',
        priority: 5,
      });

      expect(updated).toMatchObject({
        id: item.id,
        type: 'note',
        content: 'Updated memory.',
        priority: 5,
        pinned: false,
        metadata_json: { kept: true },
      });
      expect(new Date(updated.updated_at).getTime()).toBeGreaterThanOrEqual(
        new Date(item.updated_at).getTime(),
      );
    } finally {
      await cleanup();
    }
  });

  it('rolls back manual memory creation when audit event insertion fails', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      await expect(
        repos.memory.createMemoryItemWithEvent(
          {
            scopeType: 'user',
            type: 'note',
            content: 'Manual memory without audit must not persist.',
          },
          {
            eventType: 'memory.created',
            projectId: 'missing-project',
            payload: { memoryItemId: 'created-inside-transaction' },
          },
        ),
      ).rejects.toThrow();

      const rows = await repos.memory.listActiveMemory({ scopeType: 'user' });

      expect(rows.map((row) => row.content)).not.toContain(
        'Manual memory without audit must not persist.',
      );
    } finally {
      await cleanup();
    }
  });

  it('rolls back manual memory updates when audit event insertion fails', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const item = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'note',
        content: 'Original manual memory.',
      });

      await expect(
        repos.memory.updateMemoryItemWithEvents(
          {
            id: item.id,
            content: 'Updated without audit.',
          },
          [
            {
              eventType: 'memory.updated',
              memoryItemId: item.id,
              projectId: 'missing-project',
              payload: { memoryItemId: item.id },
            },
          ],
        ),
      ).rejects.toThrow();

      const persisted = await repos.memory.getMemoryItem(item.id);

      expect(persisted?.content).toBe('Original manual memory.');
    } finally {
      await cleanup();
    }
  });

  it('soft deletes memory items without returning them from project lists', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Delete Memory Project',
        type: 'chat',
        tags: [],
      });
      const item = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'fact',
        content: 'Temporary fact.',
        pinned: true,
      });

      const deleted = await repos.memory.softDeleteMemoryItem(item.id);
      const listed = await repos.memory.listProjectMemory({
        projectId: project.id,
        includeArchived: true,
      });

      expect(deleted).toMatchObject({ id: item.id, status: 'deleted', pinned: false });
      expect(listed.map((row) => row.id)).not.toContain(item.id);
    } finally {
      await cleanup();
    }
  });

  it('soft supersedes memory while preserving audit lookup and excluding normal retrieval', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Superseded Memory Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Supersession Session',
      });
      const oldMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'project-state',
        content: 'Алина планирует читать в саду.',
        metadata: { subject: { label: 'Алина' }, source: 'manual' },
      });
      const newMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'project-state',
        content: 'Алина готова попробовать речку и лес.',
      });

      const superseded = await repos.memory.supersedeMemoryItems({
        ids: [oldMemory.id],
        supersededByMemoryItemId: newMemory.id,
        reviewId: 'review-1',
        sessionId: session.id,
        reason: 'merged-by-story-scene-completion',
        supersededInto: newMemory.content,
      });
      const active = await repos.memory.listActiveMemory({
        scopeType: 'project',
        projectId: project.id,
      });
      const projectMemory = await repos.memory.listProjectMemory({ projectId: project.id });
      const reindexRows = await repos.memory.listMemoryItemsForReindex({ projectId: project.id });
      const auditItem = await repos.memory.getMemoryItem(oldMemory.id);
      const byIds = await repos.memory.listMemoryItemsByIds([oldMemory.id]);
      const events = await repos.memory.listEvents({ memoryItemId: oldMemory.id });

      expect(superseded).toEqual([
        expect.objectContaining({
          id: oldMemory.id,
          status: 'active',
          metadata_json: expect.objectContaining({
            subject: { label: 'Алина' },
            source: 'manual',
            superseded: true,
            supersededByMemoryItemId: newMemory.id,
            supersededByReviewId: 'review-1',
            supersededInSessionId: session.id,
            supersededReason: 'merged-by-story-scene-completion',
            supersededInto: newMemory.content,
          }),
        }),
      ]);
      expect(active.map((row) => row.id)).not.toContain(oldMemory.id);
      expect(projectMemory.map((row) => row.id)).not.toContain(oldMemory.id);
      expect(reindexRows.map((row) => row.id)).not.toContain(oldMemory.id);
      expect(auditItem?.id).toBe(oldMemory.id);
      expect(byIds.map((row) => row.id)).toEqual([oldMemory.id]);
      expect(events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            event_type: 'memory.superseded',
            payload_json: expect.objectContaining({
              memoryItemId: oldMemory.id,
              supersededByMemoryItemId: newMemory.id,
              reviewId: 'review-1',
              sessionId: session.id,
              reason: 'merged-by-story-scene-completion',
              supersededInto: newMemory.content,
            }),
          }),
        ]),
      );
    } finally {
      await cleanup();
    }
  });

  it('rejects superseding memory from a different project than the replacement row', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Supersede Scope Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Supersede Scope Project B',
        type: 'chat',
        tags: [],
      });
      const replacement = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'project-state',
        content: 'Project A replacement memory.',
      });
      const foreign = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectB.id,
        type: 'project-state',
        content: 'Project B memory must stay active.',
      });

      await expect(
        repos.memory.supersedeMemoryItems({
          ids: [foreign.id],
          supersededByMemoryItemId: replacement.id,
          reviewId: 'review-1',
          sessionId: 'session-1',
          reason: 'merged-by-story-scene-completion',
          supersededInto: replacement.content,
        }),
      ).rejects.toThrow('Memory item cannot be superseded outside replacement scope');
      const persistedForeign = await repos.memory.getMemoryItem(foreign.id);

      expect(persistedForeign).toMatchObject({
        id: foreign.id,
        status: 'active',
        metadata_json: {},
      });
    } finally {
      await cleanup();
    }
  });

  it('rejects superseding missing memory ids without changing valid rows', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Supersede Missing Project',
        type: 'chat',
        tags: [],
      });
      const oldMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'project-state',
        content: 'Original memory must stay untouched.',
      });
      const replacement = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'project-state',
        content: 'Replacement memory.',
      });

      await expect(
        repos.memory.supersedeMemoryItems({
          ids: [oldMemory.id, 'missing-memory-id'],
          supersededByMemoryItemId: replacement.id,
          reviewId: 'review-1',
          sessionId: 'session-1',
          reason: 'merged-by-story-scene-completion',
          supersededInto: replacement.content,
        }),
      ).rejects.toThrow('Memory item cannot be superseded: missing-memory-id.');

      await expect(repos.memory.getMemoryItem(oldMemory.id)).resolves.toMatchObject({
        id: oldMemory.id,
        status: 'active',
        metadata_json: {},
      });
    } finally {
      await cleanup();
    }
  });

  it('rolls back manual memory deletion when audit event insertion fails', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const item = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'note',
        content: 'Delete rollback memory.',
      });

      await expect(
        repos.memory.softDeleteMemoryItemWithEvent(item.id, {
          eventType: 'memory.deleted',
          memoryItemId: item.id,
          projectId: 'missing-project',
          payload: { memoryItemId: item.id },
        }),
      ).rejects.toThrow();

      const persisted = await repos.memory.getMemoryItem(item.id);

      expect(persisted).toMatchObject({ id: item.id, status: 'active', pinned: false });
    } finally {
      await cleanup();
    }
  });

  it('lists user, project, and requested session memory in ranking order', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'List Memory Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Included Session',
      });
      const otherSession = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Other Session',
      });
      const user = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'note',
        priority: 1,
        content: 'User memory.',
      });
      const projectPinned = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'fact',
        priority: 1,
        content: 'Pinned project memory.',
        pinned: true,
      });
      const sessionHigh = await repos.memory.createMemoryItem({
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        type: 'session-state',
        priority: 10,
        content: 'Session memory.',
      });
      const archived = await repos.memory.updateMemoryItem({
        id: (
          await repos.memory.createMemoryItem({
            scopeType: 'project',
            projectId: project.id,
            type: 'note',
            content: 'Archived project memory.',
          })
        ).id,
        status: 'archived',
      });
      await repos.memory.createMemoryItem({
        scopeType: 'session',
        projectId: project.id,
        sessionId: otherSession.id,
        type: 'session-state',
        content: 'Other session memory.',
      });

      const activeRows = await repos.memory.listProjectMemory({
        projectId: project.id,
        sessionId: session.id,
      });
      const withArchived = await repos.memory.listProjectMemory({
        projectId: project.id,
        sessionId: session.id,
        includeArchived: true,
      });

      expect(activeRows.map((row) => row.id)).toEqual([projectPinned.id, sessionHigh.id, user.id]);
      expect(withArchived.map((row) => row.id)).toContain(archived.id);
      expect(activeRows.map((row) => row.id)).not.toContain(archived.id);
    } finally {
      await cleanup();
    }
  });

  it('treats user memory as global and keeps archived visibility controlled by includeArchived', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Global User Memory Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Global User Memory Project B',
        type: 'chat',
        tags: [],
      });
      const activeUser = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'preference',
        content: 'User prefers concise answers.',
        pinned: true,
      });
      const archivedUserSource = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'note',
        content: 'Archived global user memory.',
      });
      const archivedUser = await repos.memory.updateMemoryItem({
        id: archivedUserSource.id,
        status: 'archived',
      });

      const projectAActive = await repos.memory.listProjectMemory({ projectId: projectA.id });
      const projectBActive = await repos.memory.listProjectMemory({ projectId: projectB.id });
      const projectAWithArchived = await repos.memory.listProjectMemory({
        projectId: projectA.id,
        includeArchived: true,
      });

      expect(activeUser.project_id).toBeNull();
      expect(activeUser.session_id).toBeNull();
      expect(activeUser.source_file_id).toBeNull();
      expect(projectAActive.map((row) => row.id)).toContain(activeUser.id);
      expect(projectBActive.map((row) => row.id)).toContain(activeUser.id);
      expect(projectAActive.map((row) => row.id)).not.toContain(archivedUser.id);
      expect(projectAWithArchived.map((row) => row.id)).toContain(archivedUser.id);
    } finally {
      await cleanup();
    }
  });

  it('lists active memory rows for semantic reindex without archived or deleted rows', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Memory Reindex Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Memory Reindex Project B',
        type: 'chat',
        tags: [],
      });
      const fileA = await repos.files.registerFile({
        projectId: projectA.id,
        originalName: 'reindex-a.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\reindex-a.md',
        sha256: 'reindex-a-memory',
        sizeBytes: 1,
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'reindex-b.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\reindex-b.md',
        sha256: 'reindex-b-memory',
        sizeBytes: 1,
      });
      const activeA = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'fact',
        content: 'Project A active memory should be reindexed.',
      });
      const activeB = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectB.id,
        type: 'fact',
        content: 'Project B active memory should be reindexed.',
      });
      const globalUser = await repos.memory.createMemoryItem({
        scopeType: 'user',
        type: 'preference',
        content: 'Global user memory should be reindexed for any project.',
      });
      const archivedSource = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'fact',
        content: 'Archived memory should not be reindexed.',
      });
      const deletedSource = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'note',
        content: 'Deleted memory should not be reindexed.',
      });
      await repos.memory.updateMemoryItem({ id: archivedSource.id, status: 'archived' });
      const deleted = await repos.memory.softDeleteMemoryItem(deletedSource.id);
      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_items')
        .values([
          {
            id: 'legacy-reindex-file-memory-project-a',
            scope_type: 'file',
            project_id: null,
            session_id: null,
            type: 'fact',
            status: 'active',
            priority: 0,
            content: 'Legacy project A file memory should be reindexed.',
            source_type: 'manual',
            source_message_id: null,
            source_file_id: fileA.id,
            pinned: false,
            confidence: null,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          },
          {
            id: 'legacy-reindex-file-memory-project-b',
            scope_type: 'file',
            project_id: null,
            session_id: null,
            type: 'fact',
            status: 'active',
            priority: 0,
            content: 'Legacy project B file memory should be reindexed.',
            source_type: 'manual',
            source_message_id: null,
            source_file_id: fileB.id,
            pinned: false,
            confidence: null,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          },
        ])
        .execute();

      const projectARows = await repos.memory.listMemoryItemsForReindex({
        projectId: projectA.id,
      });
      const projectBRows = await repos.memory.listMemoryItemsForReindex({
        projectId: projectB.id,
      });
      const projectARowIds = projectARows.map((row) => row.id);
      const projectBRowIds = projectBRows.map((row) => row.id);

      expect(projectARowIds).toHaveLength(3);
      expect(projectARowIds).toEqual(
        expect.arrayContaining([activeA.id, globalUser.id, 'legacy-reindex-file-memory-project-a']),
      );
      expect(projectARowIds).not.toContain(activeB.id);
      expect(projectARowIds).not.toContain('legacy-reindex-file-memory-project-b');
      expect(projectARowIds).not.toContain(archivedSource.id);
      expect(projectARowIds).not.toContain(deleted.id);

      expect(projectBRowIds).toHaveLength(3);
      expect(projectBRowIds).toEqual(
        expect.arrayContaining([activeB.id, globalUser.id, 'legacy-reindex-file-memory-project-b']),
      );
      expect(projectBRowIds).not.toContain(activeA.id);
      expect(projectBRowIds).not.toContain('legacy-reindex-file-memory-project-a');
    } finally {
      await cleanup();
    }
  });

  it('does not cap semantic reindex rows unless an explicit limit is provided', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Memory Reindex Limit Project',
        type: 'chat',
        tags: [],
      });
      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_items')
        .values(
          Array.from({ length: 1001 }, (_, index) => ({
            id: `reindex-limit-${String(index).padStart(4, '0')}`,
            scope_type: 'project' as const,
            project_id: project.id,
            session_id: null,
            type: 'fact' as const,
            status: 'active' as const,
            priority: 0,
            content: `Memory reindex limit row ${index}.`,
            source_type: 'manual' as const,
            source_message_id: null,
            source_file_id: null,
            pinned: false,
            confidence: null,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          })),
        )
        .execute();

      const allRows = await repos.memory.listMemoryItemsForReindex({ projectId: project.id });
      const limitedRows = await repos.memory.listMemoryItemsForReindex({
        projectId: project.id,
        limit: 7,
      });

      expect(allRows).toHaveLength(1001);
      expect(limitedRows).toHaveLength(7);
    } finally {
      await cleanup();
    }
  });

  it('rejects new user memory and candidates that carry project, session, or file refs', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Invalid User Scope Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Invalid User Scope Session',
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'user-scope-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\user-scope-source.txt',
        sha256: 'user-scope-source',
        sizeBytes: 1,
      });

      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'user',
          projectId: project.id,
          type: 'note',
          content: 'Project-associated user memory must fail.',
        }),
      ).rejects.toThrow(/global/i);
      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'user',
          sessionId: session.id,
          type: 'note',
          content: 'Session-associated user memory must fail.',
        }),
      ).rejects.toThrow(/global/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'user',
          projectId: project.id,
          type: 'note',
          content: 'Project-associated user candidate must fail.',
        }),
      ).rejects.toThrow(/global/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'user',
          sessionId: session.id,
          type: 'note',
          content: 'Session-associated user candidate must fail.',
        }),
      ).rejects.toThrow(/global/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'user',
          sourceFileId: file.id,
          type: 'note',
          content: 'File-associated user candidate must fail.',
        }),
      ).rejects.toThrow(/global/i);
    } finally {
      await cleanup();
    }
  });

  it('includes file memory only for the project that owns the source file', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'File Memory Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'File Memory Project B',
        type: 'chat',
        tags: [],
      });
      const fileA = await repos.files.registerFile({
        projectId: projectA.id,
        originalName: 'file-a.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\file-a.md',
        sha256: 'file-a-project-memory',
        sizeBytes: 1,
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'file-b.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\file-b.md',
        sha256: 'file-b-project-memory',
        sizeBytes: 1,
      });
      const memoryA = await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: projectA.id,
        sourceFileId: fileA.id,
        type: 'fact',
        content: 'File A approved memory.',
      });
      await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: projectB.id,
        sourceFileId: fileB.id,
        type: 'fact',
        content: 'File B approved memory.',
      });

      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_items')
        .values({
          id: 'legacy-file-memory-project-a',
          scope_type: 'file',
          project_id: null,
          session_id: null,
          type: 'fact',
          status: 'active',
          priority: 0,
          content: 'Legacy file A approved memory.',
          source_type: 'manual',
          source_message_id: null,
          source_file_id: fileA.id,
          pinned: false,
          confidence: null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();

      await expect(
        db
          .insertInto('memory_items')
          .values({
            id: 'malformed-file-memory-project-a-source-b',
            scope_type: 'file',
            project_id: projectA.id,
            session_id: null,
            type: 'fact',
            status: 'active',
            priority: 0,
            content: 'Malformed file B memory with project A id.',
            source_type: 'manual',
            source_message_id: null,
            source_file_id: fileB.id,
            pinned: false,
            confidence: null,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          })
          .execute(),
      ).rejects.toThrow(/project mismatch/i);

      const projectAMemory = await repos.memory.listProjectMemory({ projectId: projectA.id });
      const projectBMemory = await repos.memory.listProjectMemory({ projectId: projectB.id });

      expect(projectAMemory.map((row) => row.id)).toContain(memoryA.id);
      expect(projectAMemory.map((row) => row.id)).toContain('legacy-file-memory-project-a');
      expect(projectAMemory.map((row) => row.content)).not.toContain('File B approved memory.');
      expect(projectBMemory.map((row) => row.id)).not.toContain('legacy-file-memory-project-a');
    } finally {
      await cleanup();
    }
  });

  it('rejects new file memory and candidates without projectId', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'File Memory Requires Project',
        type: 'chat',
        tags: [],
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'requires-project.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\requires-project.md',
        sha256: 'requires-project-memory',
        sizeBytes: 1,
      });

      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'file',
          sourceFileId: file.id,
          type: 'fact',
          content: 'File memory without project must fail.',
        }),
      ).rejects.toThrow(/projectId/);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'file',
          sourceFileId: file.id,
          type: 'fact',
          content: 'File candidate without project must fail.',
        }),
      ).rejects.toThrow(/projectId/);
    } finally {
      await cleanup();
    }
  });

  it('lists active file memory through source-file project ownership', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Active File Memory Owner Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Active File Memory Owner Project B',
        type: 'chat',
        tags: [],
      });
      const fileA = await repos.files.registerFile({
        projectId: projectA.id,
        originalName: 'active-file-a.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\active-file-a.md',
        sha256: 'active-file-a-memory',
        sizeBytes: 1,
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'active-file-b.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\active-file-b.md',
        sha256: 'active-file-b-memory',
        sizeBytes: 1,
      });
      const memoryA = await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: projectA.id,
        sourceFileId: fileA.id,
        type: 'fact',
        content: 'Project A active file memory.',
      });
      await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: projectB.id,
        sourceFileId: fileB.id,
        type: 'fact',
        content: 'Project B active file memory.',
      });
      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_items')
        .values({
          id: 'legacy-active-file-memory-project-a',
          scope_type: 'file',
          project_id: null,
          session_id: null,
          type: 'fact',
          status: 'active',
          priority: 0,
          content: 'Legacy Project A active file memory.',
          source_type: 'manual',
          source_message_id: null,
          source_file_id: fileA.id,
          pinned: false,
          confidence: null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();

      const projectAFileMemory = await repos.memory.listActiveMemory({
        scopeType: 'file',
        projectId: projectA.id,
        sourceFileId: fileA.id,
      });
      const projectBFileMemory = await repos.memory.listActiveMemory({
        scopeType: 'file',
        projectId: projectB.id,
        sourceFileId: fileA.id,
      });

      expect(projectAFileMemory.map((row) => row.id)).toEqual(
        expect.arrayContaining([memoryA.id, 'legacy-active-file-memory-project-a']),
      );
      expect(projectAFileMemory.map((row) => row.content)).not.toContain(
        'Project B active file memory.',
      );
      expect(projectBFileMemory).toHaveLength(0);
      await expect(
        repos.memory.listActiveMemory({ scopeType: 'file', sourceFileId: fileA.id }),
      ).rejects.toThrow(/projectId/i);
      await expect(
        repos.memory.listActiveMemory({
          scopeType: 'project',
          projectId: projectA.id,
          sourceFileId: fileA.id,
        }),
      ).rejects.toThrow(/file/i);
    } finally {
      await cleanup();
    }
  });

  it('lists candidates, rejects candidates with reason metadata, and prevents reapproval', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Candidate Lifecycle Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });
      const projectPending = await repos.memory.createMemoryCandidate({
        scopeType: 'project',
        projectId: project.id,
        type: 'note',
        content: 'Project pending candidate.',
      });
      const sessionPending = await repos.memory.createMemoryCandidate({
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        type: 'fact',
        content: 'Pending candidate.',
      });
      const rejectedSource = await repos.memory.createMemoryCandidate({
        scopeType: 'project',
        projectId: project.id,
        type: 'note',
        content: 'Reject this candidate.',
        metadata: { source: 'test' },
      });

      const rejected = await repos.memory.rejectCandidate({
        candidateId: rejectedSource.id,
        reason: 'Неактуально',
      });
      const pendingRows = await repos.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });
      const rejectedRows = await repos.memory.listCandidates({
        projectId: project.id,
        status: 'rejected',
      });

      expect(pendingRows.map((row) => row.id).sort()).toEqual(
        [projectPending.id, sessionPending.id].sort(),
      );
      expect(rejected.candidate.metadata_json).toEqual({
        source: 'test',
        rejectionReason: 'Неактуально',
      });
      expect(rejectedRows.map((row) => row.id)).toEqual([rejectedSource.id]);
      await expect(
        repos.memory.approveCandidate({ candidateId: rejectedSource.id }),
      ).rejects.toThrow(new RangeError('Кандидат памяти недоступен.'));
      await expect(
        repos.memory.rejectCandidate({ candidateId: rejectedSource.id }),
      ).rejects.toThrow(new RangeError('Кандидат памяти недоступен.'));
    } finally {
      await cleanup();
    }
  });

  it('rejects extracted file candidates without projectId before reusing existing rows', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Extraction File Scope Requires Project',
        type: 'chat',
        tags: [],
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'extraction-file-scope.md',
        mimeType: 'text/markdown',
        filePath: 'F:\\uploads\\extraction-file-scope.md',
        sha256: 'extraction-file-scope',
        sizeBytes: 1,
      });
      const timestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_candidates')
        .values({
          id: 'legacy-extracted-file-candidate-without-project',
          scope_type: 'file',
          project_id: null,
          session_id: null,
          type: 'fact',
          content: 'File extraction duplicate.',
          confidence: 0.64,
          source_type: 'file',
          source_message_id: null,
          source_file_id: file.id,
          status: 'pending',
          metadata_json: { extractor: 'file-ingestion-chunk-v0' },
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();

      await expect(
        repos.memory.createMemoryCandidatesFromExtraction([
          {
            scopeType: 'file',
            sourceFileId: file.id,
            sourceType: 'file',
            type: 'fact',
            content: ' file   extraction duplicate. ',
            confidence: 0.64,
            metadata: { extractor: 'file-ingestion-chunk-v0' },
          },
        ]),
      ).rejects.toThrow(/projectId/i);
    } finally {
      await cleanup();
    }
  });

  it('persists extracted candidates and candidate-created events idempotently', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Extraction Persistence Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Extraction Session',
      });
      const message = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Важно: Пользователь любит короткие ответы.',
      });
      const input = {
        scopeType: 'project' as const,
        projectId: project.id,
        sessionId: session.id,
        type: 'preference' as const,
        content: ' Пользователь  любит короткие ответы. ',
        confidence: 0.78,
        sourceType: 'message' as const,
        sourceMessageId: message.id,
        metadata: {
          extractor: 'explicit-marker-v0',
          sourceRole: 'user',
          marker: 'Важно',
        },
      };

      const first = await repos.memory.createMemoryCandidatesFromExtraction([input]);
      const second = await repos.memory.createMemoryCandidatesFromExtraction([
        {
          ...input,
          content: 'пользователь любит короткие ответы.',
        },
      ]);
      const candidates = await repos.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });
      const events = await repos.memory.listEvents({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(first).toMatchObject({
        matchedCount: 1,
        createdCount: 1,
        reusedCount: 0,
      });
      expect(second).toMatchObject({
        matchedCount: 1,
        createdCount: 0,
        reusedCount: 1,
      });
      expect(second.candidates[0]?.id).toBe(first.candidates[0]?.id);
      expect(candidates).toHaveLength(1);
      expect(candidates[0]?.metadata_json).toMatchObject({
        extractor: 'explicit-marker-v0',
        normalizedContent: 'пользователь любит короткие ответы.',
      });
      expect(
        events.filter((event) => event.event_type === 'memory.candidate.created'),
      ).toHaveLength(1);
    } finally {
      await cleanup();
    }
  });

  it('does not reject approved candidates', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Approved Candidate Rejection Project',
        type: 'chat',
        tags: [],
      });
      const candidate = await repos.memory.createMemoryCandidate({
        scopeType: 'project',
        projectId: project.id,
        type: 'fact',
        content: 'Approved candidate.',
      });
      await repos.memory.approveCandidate({ candidateId: candidate.id });

      await expect(repos.memory.rejectCandidate({ candidateId: candidate.id })).rejects.toThrow(
        new RangeError('Кандидат памяти недоступен.'),
      );
    } finally {
      await cleanup();
    }
  });

  it('lists memory items by ids in requested order and memory events newest first with limit', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Memory Lookup Project',
        type: 'chat',
        tags: [],
      });
      const first = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'fact',
        content: 'First memory.',
      });
      const second = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'note',
        content: 'Second memory.',
      });
      await repos.memory.addMemoryEvent({
        eventType: 'memory.created',
        memoryItemId: first.id,
        projectId: project.id,
      });
      const projectLevel = await repos.memory.addMemoryEvent({
        eventType: 'memory.project',
        memoryItemId: first.id,
        projectId: project.id,
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Events Session',
      });
      const sessionEvent = await repos.memory.addMemoryEvent({
        eventType: 'memory.session',
        memoryItemId: second.id,
        projectId: project.id,
        sessionId: session.id,
      });
      const sharedTimestamp = '2099-05-20T12:00:00.000Z';
      await db
        .insertInto('memory_events')
        .values([
          {
            id: 'memory-event-tie-a',
            memory_item_id: first.id,
            project_id: project.id,
            session_id: null,
            event_type: 'memory.tie.a',
            payload_json: {},
            created_at: sharedTimestamp,
          },
          {
            id: 'memory-event-tie-z',
            memory_item_id: second.id,
            project_id: project.id,
            session_id: null,
            event_type: 'memory.tie.z',
            payload_json: {},
            created_at: sharedTimestamp,
          },
        ])
        .execute();

      const items = await repos.memory.listMemoryItemsByIds([second.id, 'missing', first.id]);
      const events = await repos.memory.listEvents({ projectId: project.id, limit: 1 });
      const scopedEvents = await repos.memory.listEvents({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(items.map((row) => row.id)).toEqual([second.id, first.id]);
      expect(events).toHaveLength(1);
      expect(events[0]?.id).toBe('memory-event-tie-z');
      expect(scopedEvents.map((row) => row.id)).toEqual(
        expect.arrayContaining([projectLevel.id, sessionEvent.id]),
      );
    } finally {
      await cleanup();
    }
  });

  it('does not include unrelated project-level events when listing by session only', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Session Event Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Session Event Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Session A',
      });
      const memoryA = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'note',
        content: 'Project A memory.',
      });
      const memoryB = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectB.id,
        type: 'note',
        content: 'Project B memory.',
      });
      const sessionEvent = await repos.memory.addMemoryEvent({
        eventType: 'memory.session',
        memoryItemId: memoryA.id,
        projectId: projectA.id,
        sessionId: sessionA.id,
      });
      const unrelatedProjectEvent = await repos.memory.addMemoryEvent({
        eventType: 'memory.project',
        memoryItemId: memoryB.id,
        projectId: projectB.id,
      });

      const events = await repos.memory.listEvents({ sessionId: sessionA.id });

      expect(events.map((event) => event.id)).toContain(sessionEvent.id);
      expect(events.map((event) => event.id)).not.toContain(unrelatedProjectEvent.id);
    } finally {
      await cleanup();
    }
  });

  it('walks the supersession lineage as version history ordered by the story-time spine (Ф4b)', async () => {
    const { cleanup, db, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Хроника памяти',
        type: 'interactive-story',
        tags: [],
      });
      const currentId = createId();
      const pastId = createId();
      const timestamp = nowIso();

      // Текущая версия факта (новее по хребту).
      await db
        .insertInto('memory_items')
        .values({
          id: currentId,
          scope_type: 'project',
          project_id: project.id,
          session_id: null,
          type: 'project-state',
          status: 'active',
          priority: 2,
          content: 'Алина готова к реке и лесу.',
          source_type: 'summary',
          source_message_id: null,
          source_file_id: null,
          pinned: false,
          confidence: null,
          metadata_json: jsonb({}),
          story_time_ordinal: 2,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();
      // Прошлая версия — superseded в текущую (старая строка цела, помечена ссылкой на новую).
      await db
        .insertInto('memory_items')
        .values({
          id: pastId,
          scope_type: 'project',
          project_id: project.id,
          session_id: null,
          type: 'project-state',
          status: 'active',
          priority: 1,
          content: 'Алина планирует читать в саду.',
          source_type: 'summary',
          source_message_id: null,
          source_file_id: null,
          pinned: false,
          confidence: null,
          metadata_json: jsonb({
            superseded: true,
            supersededByMemoryItemId: currentId,
            supersededInto: 'Алина готова к реке и лесу.',
          }),
          story_time_ordinal: 1,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();

      // Из текущей версии — обе версии по возрастанию ординала хребта (прошлая → текущая).
      const fromCurrent = await repos.memory.listMemoryItemHistory({
        projectId: project.id,
        memoryItemId: currentId,
      });

      expect(fromCurrent.map((row) => row.id)).toEqual([pastId, currentId]);
      expect(fromCurrent.map((row) => row.story_time_ordinal)).toEqual([1, 2]);

      // Точка входа из прошлой версии даёт тот же связный lineage.
      const fromPast = await repos.memory.listMemoryItemHistory({
        projectId: project.id,
        memoryItemId: pastId,
      });

      expect(fromPast.map((row) => row.id)).toEqual([pastId, currentId]);
    } finally {
      await cleanup();
    }
  });
});
