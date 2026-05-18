// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { runSqlMigrations } from '@main/db/migration-runner';
import { sqlMigrations } from '@main/db/migrations';
import { createRepositories } from '@main/db/repositories';
import { SEARCH_HIT_CLOSE, SEARCH_HIT_OPEN } from '@main/search/message-search';
import { createTemporaryDb } from './test-db';

async function createSearchFixture() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);
  const repos = createRepositories(temporaryDb.connection.db);
  const projectA = await repos.projects.createProject({
    title: 'Project A',
    type: 'chat',
    tags: [],
  });
  const projectB = await repos.projects.createProject({
    title: 'Project B',
    type: 'chat',
    tags: [],
  });
  const sessionA = await repos.sessions.createSession({ projectId: projectA.id, title: 'A' });
  const sessionB = await repos.sessions.createSession({ projectId: projectB.id, title: 'B' });

  await repos.messages.appendMessage({
    projectId: projectA.id,
    sessionId: sessionA.id,
    role: 'user',
    content: 'Контекст до поиска',
  });
  const target = await repos.messages.appendMessage({
    projectId: projectA.id,
    sessionId: sessionA.id,
    role: 'assistant',
    content: 'FTS найдет синюю луну',
  });
  await repos.messages.appendMessage({
    projectId: projectA.id,
    sessionId: sessionA.id,
    role: 'user',
    content: 'Контекст после поиска',
  });
  await repos.messages.appendMessage({
    projectId: projectB.id,
    sessionId: sessionB.id,
    role: 'assistant',
    content: 'Синяя луна в другом проекте',
  });

  return { ...temporaryDb, projectA, projectB, repos, sessionA, sessionB, target };
}

describe('message FTS search', () => {
  it('finds messages with project, session and role filters plus context', async () => {
    const fixture = await createSearchFixture();

    try {
      const results = await fixture.repos.messages.searchMessages({
        query: 'синюю луну',
        projectId: fixture.projectA.id,
        sessionId: fixture.sessionA.id,
        role: 'assistant',
        contextLimit: 1,
        limit: 10,
      });

      expect(results).toHaveLength(1);
      expect(results[0]?.message.id).toBe(fixture.target.id);
      expect(results[0]?.snippet).toContain(SEARCH_HIT_OPEN);
      expect(results[0]?.snippet).toContain(SEARCH_HIT_CLOSE);
      expect(results[0]?.contextBefore[0]?.content).toBe('Контекст до поиска');
      expect(results[0]?.contextAfter[0]?.content).toBe('Контекст после поиска');
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps FTS rows synchronized after message updates', async () => {
    const fixture = await createSearchFixture();

    try {
      await fixture.repos.messages.updateMessage({
        id: fixture.target.id,
        content: 'Теперь тут зеленая комета',
      });

      await expect(
        fixture.repos.messages.searchMessages({
          query: 'синюю',
          projectId: fixture.projectA.id,
          limit: 10,
        }),
      ).resolves.toHaveLength(0);
      await expect(
        fixture.repos.messages.searchMessages({
          query: 'зеленая комета',
          projectId: fixture.projectA.id,
          limit: 10,
        }),
      ).resolves.toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });
});
