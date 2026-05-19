// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

async function createFixture() {
  const postgres = await createPostgresTestDb();
  const db = createPostgresKysely(postgres.pool);
  await runPostgresMigrations(postgres.pool, postgresMigrations);
  const repos = createRepositories(db);
  const project = await repos.projects.createProject({
    title: 'Big History',
    type: 'chat',
    tags: [],
  });
  const session = await repos.sessions.createSession({
    projectId: project.id,
    title: 'Default',
  });

  for (let index = 0; index < 125; index += 1) {
    await repos.messages.appendMessage({
      projectId: project.id,
      sessionId: session.id,
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `Сообщение номер ${index}`,
    });
  }

  return {
    project,
    repos,
    session,
    cleanup: async () => {
      await db.destroy();
      await postgres.cleanup();
    },
  };
}

describe('message history pagination', () => {
  it('loads the latest page ascending and reports older history', async () => {
    const fixture = await createFixture();

    try {
      const page = await fixture.repos.messages.listMessagePage({
        sessionId: fixture.session.id,
        limit: 50,
      });

      expect(page.messages).toHaveLength(50);
      expect(page.messages[0]?.order_index).toBe(75);
      expect(page.messages.at(-1)?.order_index).toBe(124);
      expect(page.pageInfo).toMatchObject({
        oldestOrderIndex: 75,
        newestOrderIndex: 124,
        hasMoreBefore: true,
        hasMoreAfter: false,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('loads older pages before a cursor', async () => {
    const fixture = await createFixture();

    try {
      const older = await fixture.repos.messages.listMessagePage({
        sessionId: fixture.session.id,
        beforeOrderIndex: 75,
        limit: 50,
      });

      expect(older.messages[0]?.order_index).toBe(25);
      expect(older.messages.at(-1)?.order_index).toBe(74);
      expect(older.pageInfo.hasMoreBefore).toBe(true);
      expect(older.pageInfo.hasMoreAfter).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });

  it('loads a window around a target message for jump-to-result', async () => {
    const fixture = await createFixture();

    try {
      const target = (
        await fixture.repos.messages.listMessagePage({
          sessionId: fixture.session.id,
          beforeOrderIndex: 61,
          limit: 1,
        })
      ).messages[0];

      expect(target?.order_index).toBe(60);

      const around = await fixture.repos.messages.getMessagesAround({
        messageId: target.id,
        beforeLimit: 2,
        afterLimit: 2,
      });

      expect(around.messages.map((message) => message.order_index)).toEqual([58, 59, 60, 61, 62]);
      expect(around.pageInfo.targetMessageId).toBe(target.id);
      expect(around.pageInfo.hasMoreBefore).toBe(true);
      expect(around.pageInfo.hasMoreAfter).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });
});
