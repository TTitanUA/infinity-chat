// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

describe('copilot proposals repository', () => {
  it('creates, lists, counts pending, and transitions status', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });
      const thread = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Тред соавтора',
        settings: { kind: 'copilot-thread' },
      });
      const otherThread = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Другой тред',
        settings: { kind: 'copilot-thread' },
      });

      const proposal = await repos.copilotProposals.create({
        projectId: project.id,
        threadSessionId: thread.id,
        kind: 'entity.patch',
        payload: { entityId: 'character-anna', summary: 'Новый текст.' },
        provenance: { source: 'thread', operation: 'author-note' },
      });

      expect(proposal).toMatchObject({
        project_id: project.id,
        thread_session_id: thread.id,
        message_id: null,
        kind: 'entity.patch',
        payload_json: { entityId: 'character-anna', summary: 'Новый текст.' },
        status: 'pending',
        provenance_json: { source: 'thread', operation: 'author-note' },
        applied_at: null,
        error: null,
      });

      await expect(repos.copilotProposals.getById(proposal.id)).resolves.toMatchObject({
        id: proposal.id,
      });
      await expect(repos.copilotProposals.getById('missing-id')).resolves.toBeNull();

      const otherThreadProposal = await repos.copilotProposals.create({
        projectId: project.id,
        threadSessionId: otherThread.id,
        kind: 'entity.create',
        payload: { kindId: 'character', name: 'Марк', attributes: {} },
      });

      await expect(
        repos.copilotProposals.listByProject({ projectId: project.id }),
      ).resolves.toEqual([
        expect.objectContaining({ id: proposal.id }),
        expect.objectContaining({ id: otherThreadProposal.id }),
      ]);
      await expect(
        repos.copilotProposals.listByProject({ projectId: project.id, threadSessionId: thread.id }),
      ).resolves.toEqual([expect.objectContaining({ id: proposal.id })]);
      await expect(
        repos.copilotProposals.listByProject({ projectId: project.id, status: 'pending' }),
      ).resolves.toHaveLength(2);
      await expect(
        repos.copilotProposals.listByThread(thread.id),
      ).resolves.toEqual([expect.objectContaining({ id: proposal.id })]);

      const pendingCounts = await repos.copilotProposals.countPendingByThread([
        thread.id,
        otherThread.id,
      ]);

      expect(pendingCounts.get(thread.id)).toBe(1);
      expect(pendingCounts.get(otherThread.id)).toBe(1);
      await expect(repos.copilotProposals.countPendingByThread([])).resolves.toEqual(new Map());

      const accepted = await repos.copilotProposals.updateStatus({
        id: proposal.id,
        status: 'accepted',
        appliedAt: '2026-07-01T12:00:00.000Z',
        error: null,
        provenance: { source: 'thread', operation: 'author-note', appliedEntityId: 'character-anna' },
      });

      expect(accepted).toMatchObject({
        status: 'accepted',
        applied_at: new Date('2026-07-01T12:00:00.000Z'),
        error: null,
        provenance_json: {
          source: 'thread',
          operation: 'author-note',
          appliedEntityId: 'character-anna',
        },
      });

      const pendingCountsAfterAccept = await repos.copilotProposals.countPendingByThread([
        thread.id,
      ]);

      expect(pendingCountsAfterAccept.get(thread.id) ?? 0).toBe(0);

      const rejected = await repos.copilotProposals.updateStatus({
        id: otherThreadProposal.id,
        status: 'rejected',
      });

      expect(rejected.status).toBe('rejected');
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('records an apply failure without changing status away from pending', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });
      const thread = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Тред соавтора',
        settings: { kind: 'copilot-thread' },
      });
      const proposal = await repos.copilotProposals.create({
        projectId: project.id,
        threadSessionId: thread.id,
        kind: 'entity.patch',
        payload: { entityId: 'missing-entity' },
      });

      const failed = await repos.copilotProposals.updateStatus({
        id: proposal.id,
        status: 'pending',
        error: 'Сущность недоступна: missing-entity.',
      });

      expect(failed).toMatchObject({
        status: 'pending',
        applied_at: null,
        error: 'Сущность недоступна: missing-entity.',
      });
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('cascades deletion when the owning project is deleted', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Проект под снос',
        type: 'interactive-story',
        tags: [],
      });
      const thread = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Тред соавтора',
        settings: { kind: 'copilot-thread' },
      });
      const proposal = await repos.copilotProposals.create({
        projectId: project.id,
        threadSessionId: thread.id,
        kind: 'entity.patch',
        payload: { entityId: 'character-anna' },
      });

      await db.deleteFrom('projects').where('id', '=', project.id).execute();

      await expect(repos.copilotProposals.getById(proposal.id)).resolves.toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('cascades deletion when the owning thread session is deleted', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });
      const thread = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Тред соавтора',
        settings: { kind: 'copilot-thread' },
      });
      const proposal = await repos.copilotProposals.create({
        projectId: project.id,
        threadSessionId: thread.id,
        kind: 'entity.patch',
        payload: { entityId: 'character-anna' },
      });

      await db.deleteFrom('sessions').where('id', '=', thread.id).execute();

      await expect(repos.copilotProposals.getById(proposal.id)).resolves.toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
