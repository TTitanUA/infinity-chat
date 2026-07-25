// @vitest-environment node

// requirePlayableStoryScene (packages/server/src/db/repositories/messages.ts) — гард, который
// storyRuntime:sendTurn/narrator-response ставят на appendMessage(..., { requireStoryScenePlayable:
// true }). Он бьётся в реальную транзакцию Kysely (SELECT ... FOR UPDATE на sessions), поэтому
// проверяется только против реального Postgres (тот же паттерн, что в
// story-completion-repository.test.ts / message-history-pagination.test.ts), а не через мок
// репозитория. Новый кейс (00plans/story-completion-gathering-plan.md): фаза 'completing'
// (посекционный сбор итогов сцены идёт) должна отклонять новые ходы отдельным сообщением, как и
// 'completed', вместо падения в общий «Сцена еще не готова.» или (хуже) успешной вставки хода,
// которая молча разъедется с гатерингом.

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

const timestamp = '2026-07-25T10:00:00.000Z';

function preparedSceneSetup() {
  return {
    confirmed: true,
    confirmedAt: timestamp,
    location: 'Кухня',
    locationEntityId: null,
    participants: ['hero'],
    actors: [],
    openingSituation: 'Чайник свистит.',
    possibleDevelopments: [],
    softLengthTarget: { unit: 'turns', value: null, note: '' },
    references: { fileIds: [], memoryItemIds: [], storyEntityIds: [], storyEventIds: [] },
  };
}

function pendingCompletionGathering() {
  const sectionIds = [
    'tail-checkpoint',
    'scene-summary',
    'canon-events',
    'canon-facts',
    'storylines',
    'relations',
    'attributes',
    'beliefs',
    'phantoms',
  ] as const;

  return {
    version: 1,
    id: 'gathering-1',
    startedAt: timestamp,
    updatedAt: timestamp,
    sourceLastMessageId: null,
    resumePhase: 'playing' as const,
    turnCount: 1,
    sections: Object.fromEntries(
      sectionIds.map((id) => [id, { status: 'pending', updatedAt: timestamp }]),
    ),
    partials: {},
  };
}

async function createFixture() {
  const postgres = await createPostgresTestDb();
  const db = createPostgresKysely(postgres.pool);
  await runPostgresMigrations(postgres.pool, postgresMigrations);
  const repos = createRepositories(db);
  const project = await repos.projects.createProject({
    title: 'Тихий двор',
    type: 'interactive-story',
    tags: [],
  });

  return {
    project,
    repos,
    cleanup: async () => {
      await db.destroy();
      await postgres.cleanup();
    },
  };
}

describe('requirePlayableStoryScene guard (messages.appendMessage requireStoryScenePlayable)', () => {
  it("rejects appendMessage while the scene is in phase 'completing' (section-based completion gathering in progress)", async () => {
    const fixture = await createFixture();

    try {
      const session = await fixture.repos.sessions.createSession({
        projectId: fixture.project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completing',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
            completionGathering: pendingCompletionGathering(),
          },
        },
      });

      await expect(
        fixture.repos.messages.appendMessage({
          projectId: fixture.project.id,
          sessionId: session.id,
          role: 'user',
          content: 'Продолжаю разговор.',
          requireStoryScenePlayable: true,
        }),
      ).rejects.toThrow('Идёт сбор итогов сцены');

      // Ходы не должны просочиться, пока сбор итогов идёт.
      const page = await fixture.repos.messages.listMessagePage({ sessionId: session.id, limit: 10 });
      expect(page.messages).toHaveLength(0);
    } finally {
      await fixture.cleanup();
    }
  });

  it("still rejects appendMessage for an already-'completed' scene (unchanged behavior)", async () => {
    const fixture = await createFixture();

    try {
      const session = await fixture.repos.sessions.createSession({
        projectId: fixture.project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            readyAt: timestamp,
            completedAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      });

      await expect(
        fixture.repos.messages.appendMessage({
          projectId: fixture.project.id,
          sessionId: session.id,
          role: 'user',
          content: 'Продолжаю разговор.',
          requireStoryScenePlayable: true,
        }),
      ).rejects.toThrow('Сцена уже завершена.');
    } finally {
      await fixture.cleanup();
    }
  });

  it("allows appendMessage for a 'playing' scene with confirmed preparation (control case — guard is not overly strict)", async () => {
    const fixture = await createFixture();

    try {
      const session = await fixture.repos.sessions.createSession({
        projectId: fixture.project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'playing',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      });

      const message = await fixture.repos.messages.appendMessage({
        projectId: fixture.project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Продолжаю разговор.',
        requireStoryScenePlayable: true,
      });

      expect(message.content).toBe('Продолжаю разговор.');
    } finally {
      await fixture.cleanup();
    }
  });
});
