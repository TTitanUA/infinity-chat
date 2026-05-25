// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

const timestamp = '2026-05-25T10:00:00.000Z';

describe('story completion repository', () => {
  it('atomically applies a pending completion review once', async () => {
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
      const pendingReview = completionReviewPacket(project.id, 'scene-1', 'pending');
      const appliedReview = {
        ...pendingReview,
        status: 'applied',
        appliedAt: timestamp,
        applied: {
          memoryItemIds: ['memory-promoted-1'],
          storyEventIds: ['event-promoted-1'],
        },
      };
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      const result = await repos.storyCompletion.applyCompletionReview({
        projectId: project.id,
        sessionId: session.id,
        reviewId: pendingReview.id,
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: appliedReview,
          },
        },
        memoryPromotions: [
          {
            id: 'memory-promoted-1',
            type: 'project-state',
            content: 'Анна доверяет герою записку.',
            priority: 2,
            pinned: true,
            confidence: 0.9,
            metadata: { sourceReviewId: pendingReview.id },
          },
        ],
        storyEvents: [
          {
            id: 'event-promoted-1',
            summary: 'Анна передала герою записку.',
            sceneKey: 'Завтрак',
            storyTime: 'утро',
            attributes: { sourceReviewId: pendingReview.id },
          },
        ],
      });

      await expect(
        repos.storyCompletion.applyCompletionReview({
          projectId: project.id,
          sessionId: session.id,
          reviewId: pendingReview.id,
          settings: result.session.settings_json,
          memoryPromotions: [
            {
              id: 'memory-promoted-2',
              type: 'project-state',
              content: 'Дубликат не должен появиться.',
              priority: 1,
              pinned: false,
              metadata: {},
            },
          ],
          storyEvents: [
            {
              id: 'event-promoted-2',
              summary: 'Дубликат канона не должен появиться.',
              attributes: {},
            },
          ],
        }),
      ).rejects.toThrow('уже применен');

      await expect(repos.memory.listProjectMemory({ projectId: project.id })).resolves.toEqual([
        expect.objectContaining({
          id: 'memory-promoted-1',
          scope_type: 'project',
          session_id: null,
          content: 'Анна доверяет герою записку.',
        }),
      ]);
      await expect(repos.storyCodex.listEvents({ projectId: project.id })).resolves.toEqual([
        expect.objectContaining({
          id: 'event-promoted-1',
          session_id: null,
          status: 'canon',
          summary: 'Анна передала герою записку.',
        }),
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});

function completionReviewPacket(
  projectId: string,
  sessionId: string,
  status: 'pending' | 'applied',
) {
  return {
    version: 1,
    id: 'review-1',
    status,
    projectId,
    sessionId,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: {
      lastMessageId: 'assistant-1',
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Анна и герой договорились поговорить позже.',
      decision: 'approved',
    },
    memoryPromotions: [],
    canonEvents: [],
    patchNotes: [],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };
}
