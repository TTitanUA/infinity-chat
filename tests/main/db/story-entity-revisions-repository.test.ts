// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import {
  buildStoryEntityRevisionSlice,
  buildStoryRelationRevisionSlice,
  buildStorySubjectiveRevisionSlice,
} from '@main/db/repositories/story-entity-revisions';
import { createPostgresTestDb } from './postgres-test-db';

describe('story entity revisions repository', () => {
  it('records a revision round-trip with a decoded delta', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna } = await createStoryFixture(repos);
      const after = buildStoryEntityRevisionSlice(anna);

      const recorded = await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: 'scene-1',
        targetKind: 'entity',
        targetId: anna.id,
        op: 'create',
        before: null,
        after,
      });
      const listed = await repos.storyEntityRevisions.listSceneRevisions({
        projectId: project.id,
        sourceSceneKey: 'scene-1',
      });
      const forTarget = await repos.storyEntityRevisions.listTargetRevisions({
        projectId: project.id,
        targetKind: 'entity',
        targetId: anna.id,
      });

      expect(recorded.op).toBe('create');
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        id: recorded.id,
        project_id: project.id,
        source_session_id: session.id,
        source_scene_key: 'scene-1',
        target_kind: 'entity',
        target_id: anna.id,
        op: 'create',
        delta_json: { before: null, after: expect.objectContaining({ label: 'Anna' }) },
      });
      expect(forTarget.map((row) => row.id)).toEqual([recorded.id]);
    } finally {
      await cleanup();
    }
  });

  it('summarises revision counts grouped by session with the current title as display', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player } = await createStoryFixture(repos);
      // Одноимённая сцена: заголовки неуникальны, сводка обязана разделять их по sessionId.
      const twin = await repos.sessions.createSession({
        projectId: project.id,
        title: session.title,
      });

      for (const target of [anna, anna]) {
        await repos.storyEntityRevisions.recordRevision({
          projectId: project.id,
          sourceSessionId: session.id,
          sourceSceneKey: session.title,
          targetKind: 'entity',
          targetId: target.id,
          op: 'create',
          before: null,
          after: buildStoryEntityRevisionSlice(target),
        });
      }
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: twin.id,
        sourceSceneKey: twin.title,
        targetKind: 'entity',
        targetId: player.id,
        op: 'create',
        before: null,
        after: buildStoryEntityRevisionSlice(player),
      });

      const summaries = await repos.storyEntityRevisions.listSceneRevisionSummaries({
        projectId: project.id,
      });
      const bySession = new Map(summaries.map((row) => [row.sessionId, row]));

      expect(summaries).toHaveLength(2);
      expect(bySession.get(session.id)?.revisionCount).toBe(2);
      expect(bySession.get(twin.id)?.revisionCount).toBe(1);
      expect(summaries.every((row) => row.title === 'Scene')).toBe(true);
      expect(summaries.every((row) => row.lastAppliedAt.length > 0)).toBe(true);

      // После переименования сводка показывает ТЕКУЩИЙ заголовок, а не ключ времён записи.
      await repos.sessions.updateSession({ id: twin.id, title: 'Renamed scene' });
      const renamed = await repos.storyEntityRevisions.listSceneRevisionSummaries({
        projectId: project.id,
      });

      expect(renamed.find((row) => row.sessionId === twin.id)?.title).toBe('Renamed scene');
    } finally {
      await cleanup();
    }
  });

  it('reverts a created entity by archiving it and removes the scene revisions', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna } = await createStoryFixture(repos);

      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: 'scene-1',
        targetKind: 'entity',
        targetId: anna.id,
        op: 'create',
        before: null,
        after: buildStoryEntityRevisionSlice(anna),
      });

      const result = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });
      const survivors = await repos.storyCodex.listEntities({ projectId: project.id });
      const archived = await repos.storyCodex.listEntities({
        projectId: project.id,
        includeArchived: true,
      });
      const remaining = await repos.storyEntityRevisions.listSceneRevisions({
        projectId: project.id,
        sourceSceneKey: 'scene-1',
      });

      expect(result).toMatchObject({ archivedEntities: 1, removedRevisions: 1, skippedDiverged: 0 });
      expect(survivors.map((row) => row.id)).not.toContain(anna.id);
      expect(archived.find((row) => row.id === anna.id)?.status).toBe('archived');
      expect(remaining).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('reverts an updated entity by restoring the prior slice', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna } = await createStoryFixture(repos);
      const before = buildStoryEntityRevisionSlice(anna);

      const updated = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: anna.id,
        summary: 'Anna is now wary.',
        attributes: { mood: 'wary' },
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: 'scene-1',
        targetKind: 'entity',
        targetId: anna.id,
        op: 'update',
        before,
        after: buildStoryEntityRevisionSlice(updated),
      });

      const result = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });
      const [restored] = await repos.storyCodex.listEntities({ projectId: project.id });

      expect(result).toMatchObject({ restoredTargets: 1, removedRevisions: 1, skippedDiverged: 0 });
      expect(restored?.summary).toBe(anna.summary);
      expect(buildStoryEntityRevisionSlice(restored!)).toEqual(before);
    } finally {
      await cleanup();
    }
  });

  it('skips a diverged target without clobbering a later change', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna } = await createStoryFixture(repos);

      const firstEdit = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: anna.id,
        summary: 'Scene 1 made Anna nervous.',
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: 'scene-1',
        targetKind: 'entity',
        targetId: anna.id,
        op: 'update',
        before: buildStoryEntityRevisionSlice(anna),
        after: buildStoryEntityRevisionSlice(firstEdit),
      });

      // A later scene overwrites the same slice: revert of scene-1 must NOT clobber it.
      const laterEdit = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: anna.id,
        summary: 'Scene 2 made Anna furious.',
      });

      const result = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });
      const [current] = await repos.storyCodex.listEntities({ projectId: project.id });
      const remaining = await repos.storyEntityRevisions.listSceneRevisions({
        projectId: project.id,
        sourceSceneKey: 'scene-1',
      });

      expect(result).toMatchObject({
        restoredTargets: 0,
        archivedEntities: 0,
        skippedDiverged: 1,
        removedRevisions: 1,
      });
      expect(current?.summary).toBe(laterEdit.summary);
      expect(remaining).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('reverts a created subjective belief by deleting it, leaving an updated relation restorable', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player } = await createStoryFixture(repos);

      const belief = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'belief',
        stateKey: 'reveal:role',
        value: subjectiveValue({ summary: 'Игрок — шпион' }),
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: 'scene-2',
        targetKind: 'subjective',
        targetId: belief.id,
        op: 'create',
        before: null,
        after: buildStorySubjectiveRevisionSlice(belief),
      });

      const relation = await repos.storyCodex.createRelation({
        projectId: project.id,
        sourceEntityId: anna.id,
        targetEntityId: player.id,
        relationType: 'ally',
        reachJson: { all: true, holders: [] },
      });
      const beforeRelation = buildStoryRelationRevisionSlice(relation);
      const updatedRelation = await repos.storyCodex.updateRelation({
        projectId: project.id,
        id: relation.id,
        relationType: 'rival',
        reachJson: { all: false, holders: [] },
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: 'scene-2',
        targetKind: 'relation',
        targetId: relation.id,
        op: 'update',
        before: beforeRelation,
        after: buildStoryRelationRevisionSlice(updatedRelation),
      });

      const result = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });
      const beliefs = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });
      const [restoredRelation] = await repos.storyCodex.listRelations({ projectId: project.id });
      const secondRevert = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });

      expect(result).toMatchObject({
        deletedSubjectiveStates: 1,
        restoredTargets: 1,
        removedRevisions: 2,
      });
      expect(beliefs.filter((row) => row.state_key === 'reveal:role')).toEqual([]);
      expect(restoredRelation).toMatchObject({
        relation_type: 'ally',
        reach_json: { all: true, holders: [] },
      });
      expect(secondRevert).toMatchObject({ removedRevisions: 0, restoredTargets: 0 });
    } finally {
      await cleanup();
    }
  });

  it('reverts by session id: a renamed scene still reverts, a same-titled twin stays intact', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player } = await createStoryFixture(repos);
      // Одноимённая завершённая сцена-«близнец»: прежний откат по scene key = title инвертировал
      // бы и её вклад заодно.
      const twin = await repos.sessions.createSession({
        projectId: project.id,
        title: session.title,
      });

      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: session.id,
        sourceSceneKey: session.title,
        targetKind: 'entity',
        targetId: anna.id,
        op: 'create',
        before: null,
        after: buildStoryEntityRevisionSlice(anna),
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: twin.id,
        sourceSceneKey: twin.title,
        targetKind: 'entity',
        targetId: player.id,
        op: 'create',
        before: null,
        after: buildStoryEntityRevisionSlice(player),
      });

      // Переименование между записью и откатом: ключ-заголовок больше не совпадает, откат по
      // sessionId это не волнует.
      await repos.sessions.updateSession({ id: session.id, title: 'Renamed after apply' });

      const result = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });
      const summaries = await repos.storyEntityRevisions.listSceneRevisionSummaries({
        projectId: project.id,
      });
      const entities = await repos.storyCodex.listEntities({ projectId: project.id });

      // Откат нашёл ревизию переименованной сцены (anna заархивирована)...
      expect(result).toMatchObject({ archivedEntities: 1, removedRevisions: 1 });
      expect(entities.map((row) => row.id)).not.toContain(anna.id);
      // ...а вклад одноимённого близнеца цел: и ревизия в сводке, и сама сущность.
      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toMatchObject({ sessionId: twin.id, revisionCount: 1 });
      expect(entities.map((row) => row.id)).toContain(player.id);
    } finally {
      await cleanup();
    }
  });
});

async function createMigratedRepositories() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);

  return {
    repos: createRepositories(db),
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

async function createStoryFixture(repos: ReturnType<typeof createRepositories>) {
  const project = await repos.projects.createProject({
    title: 'Revision Story',
    type: 'interactive-story',
    tags: [],
  });
  const session = await repos.sessions.createSession({
    projectId: project.id,
    title: 'Scene',
  });
  const anna = await repos.storyCodex.createEntity({
    projectId: project.id,
    kindId: 'character',
    label: 'Anna',
    summary: 'Anna is calm.',
    attributes: { mood: 'calm' },
  });
  const player = await repos.storyCodex.createEntity({
    projectId: project.id,
    kindId: 'character',
    label: 'Player',
  });

  return { project, session, anna, player };
}

function subjectiveValue(overrides: Record<string, unknown> = {}) {
  return {
    summary: 'A belief takes shape.',
    evidence: ['Revealed by the GM.'],
    confidence: 0.6,
    polarity: 0,
    band: null,
    details: {},
    ...overrides,
  };
}
