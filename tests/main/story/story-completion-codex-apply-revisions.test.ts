// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import type { StoryCompletionCodexApplyDependencies } from '@main/story/story-scene-completion-codex-apply';
import { applyStoryCompletionCodexEntities } from '@main/story/story-scene-completion-codex-apply';
import { storyCompletionReviewPacketSchema } from '@shared/story-completion';
import { createPostgresTestDb } from '../db/postgres-test-db';

const timestamp = '2026-06-18T10:00:00.000Z';

describe('story completion codex apply → revision log', () => {
  it('records revisions once (idempotent) and revertScene undoes the scene', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Codex Apply Story',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Деревня',
      });
      const existingRule = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'rule',
        label: 'Старое правило',
        summary: 'Старое правило сцены.',
        attributes: { fact: 'old fact' },
      });

      const deps: StoryCompletionCodexApplyDependencies = {
        listEntities: (input) => repos.storyCodex.listEntities(input),
        createEntity: (input) => repos.storyCodex.createEntity(input),
        updateEntity: (input) => repos.storyCodex.updateEntity(input),
        recordRevision: (input) => repos.storyEntityRevisions.recordRevision(input),
      };
      const review = reviewPacket(project.id, session.id, existingRule.id);

      const first = await applyStoryCompletionCodexEntities({
        deps,
        projectId: project.id,
        sceneKey: session.title,
        review,
        step: 'all',
      });
      // Re-applying the resulting review (appliedEntityId now set) must be a no-op.
      const second = await applyStoryCompletionCodexEntities({
        deps,
        projectId: project.id,
        sceneKey: session.title,
        review: first.review,
        step: 'all',
      });

      const revisions = await repos.storyEntityRevisions.listSceneRevisions({
        projectId: project.id,
        sourceSceneKey: session.title,
      });
      const createdRule = first.indexedEntities.find((row) => row.id !== existingRule.id);

      expect(first.indexedEntities).toHaveLength(2);
      expect(second.indexedEntities).toEqual([]);
      expect(revisions).toHaveLength(2);
      expect(revisions.map((row) => row.op).sort()).toEqual(['create', 'update']);

      const revert = await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSceneKey: session.title,
      });
      const active = await repos.storyCodex.listEntities({ projectId: project.id });
      const restoredRule = active.find((row) => row.id === existingRule.id);

      expect(revert).toMatchObject({
        removedRevisions: 2,
        archivedEntities: 1,
        restoredTargets: 1,
        skippedDiverged: 0,
      });
      // The newly created rule is archived; the updated rule is back to its pre-scene state.
      expect(active.map((row) => row.id)).not.toContain(createdRule?.id);
      expect(restoredRule?.summary).toBe(existingRule.summary);
      expect(restoredRule?.attributes_json).toMatchObject({ fact: 'old fact' });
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

function reviewPacket(projectId: string, sessionId: string, existingRuleId: string) {
  return storyCompletionReviewPacketSchema.parse({
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId,
    sessionId,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
    sceneSummary: { text: 'Итог сцены.', decision: 'approved' },
    canonFacts: [
      {
        id: 'fact-new',
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Новый запрет',
          label: 'Новый запрет',
          summary: 'В деревне нельзя выходить ночью.',
          fact: 'Ночью двери запирают.',
          status: 'принято',
        },
        decision: 'approved',
      },
      {
        id: 'fact-update',
        relation: 'refinement',
        action: 'update',
        existingEntity: {
          id: existingRuleId,
          refSlug: null,
          label: 'Старое правило',
          name: 'Старое правило',
          fact: 'old fact',
        },
        result: {
          name: 'Старое правило',
          label: 'Старое правило',
          summary: 'Уточнённое правило сцены.',
          fact: 'Уточнённый факт.',
          status: 'принято',
        },
        decision: 'approved',
      },
    ],
  });
}
