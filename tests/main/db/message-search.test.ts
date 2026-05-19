// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories, type Repositories } from '@main/db/repositories';
import type { MessageRow } from '@main/db/schema';
import { SEARCH_HIT_CLOSE, SEARCH_HIT_OPEN } from '@main/search/message-search';
import { createPostgresTestDb } from './postgres-test-db';

type SearchFixture = {
  readonly cleanup: () => Promise<void>;
  readonly projectA: Awaited<ReturnType<Repositories['projects']['createProject']>>;
  readonly projectB: Awaited<ReturnType<Repositories['projects']['createProject']>>;
  readonly repos: Repositories;
  readonly sessionA: Awaited<ReturnType<Repositories['sessions']['createSession']>>;
  readonly sessionA2: Awaited<ReturnType<Repositories['sessions']['createSession']>>;
  readonly sessionB: Awaited<ReturnType<Repositories['sessions']['createSession']>>;
  readonly target: MessageRow;
};

let fixture: SearchFixture | null = null;

async function createSearchFixture(): Promise<SearchFixture> {
  const postgres = await createPostgresTestDb();
  const db = createPostgresKysely(postgres.pool);

  await runPostgresMigrations(postgres.pool, postgresMigrations);

  const repos = createRepositories(db);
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
  const sessionA2 = await repos.sessions.createSession({ projectId: projectA.id, title: 'A2' });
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
    content: 'Postgres хранит переписку, а Qdrant отвечает за векторы',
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
    content: 'Postgres и Qdrant в другом проекте',
  });
  await repos.messages.appendMessage({
    projectId: projectA.id,
    sessionId: sessionA2.id,
    role: 'assistant',
    content: 'Postgres и Qdrant в другой сессии',
  });
  await repos.messages.appendMessage({
    projectId: projectA.id,
    sessionId: sessionA.id,
    role: 'user',
    content: 'Postgres и Qdrant от пользователя',
  });

  return {
    cleanup: async () => {
      await db.destroy();
      await postgres.cleanup();
    },
    projectA,
    projectB,
    repos,
    sessionA,
    sessionA2,
    sessionB,
    target,
  };
}

describe('Postgres message search', () => {
  beforeEach(async () => {
    fixture = await createSearchFixture();
  });

  afterEach(async () => {
    await fixture?.cleanup();
    fixture = null;
  });

  it('finds messages with project, session and role filters plus context', async () => {
    const results = await fixture!.repos.messages.searchMessages({
      query: 'Postgres Qdrant',
      projectId: fixture!.projectA.id,
      sessionId: fixture!.sessionA.id,
      role: 'assistant',
      contextLimit: 1,
      limit: 10,
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.message.id).toBe(fixture!.target.id);
    expect(results[0]?.message).not.toHaveProperty('search_vector');
    expect(results[0]?.snippet).toContain(SEARCH_HIT_OPEN);
    expect(results[0]?.snippet).toContain(SEARCH_HIT_CLOSE);
    expect(results[0]?.contextBefore[0]?.content).toBe('Контекст до поиска');
    expect(results[0]?.contextBefore[0]).not.toHaveProperty('search_vector');
    expect(results[0]?.contextAfter[0]?.content).toBe('Контекст после поиска');
    expect(results[0]?.contextAfter[0]).not.toHaveProperty('search_vector');
  });

  it('keeps search_vector synchronized after message updates', async () => {
    await fixture!.repos.messages.updateMessage({
      id: fixture!.target.id,
      content: 'Теперь тут зеленая комета',
    });

    await expect(
      fixture!.repos.messages.searchMessages({
        query: 'Postgres Qdrant',
        projectId: fixture!.projectA.id,
        limit: 10,
      }),
    ).resolves.toHaveLength(2);
    await expect(
      fixture!.repos.messages.searchMessages({
        query: 'зеленая комета',
        projectId: fixture!.projectA.id,
        limit: 10,
      }),
    ).resolves.toHaveLength(1);
  });

  it('matches multi-token queries without requiring a contiguous raw phrase', async () => {
    const results = await fixture!.repos.messages.searchMessages({
      query: 'Postgres векторы',
      projectId: fixture!.projectA.id,
      sessionId: fixture!.sessionA.id,
      role: 'assistant',
      limit: 10,
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.message.id).toBe(fixture!.target.id);
  });

  it('treats user query metacharacters as literal searchable text', async () => {
    await fixture!.repos.messages.appendMessage({
      projectId: fixture!.projectA.id,
      sessionId: fixture!.sessionA.id,
      role: 'assistant',
      content: 'alphaXomega should not match an underscore query',
    });
    await fixture!.repos.messages.appendMessage({
      projectId: fixture!.projectA.id,
      sessionId: fixture!.sessionA.id,
      role: 'assistant',
      content: 'alpha omega should not match an underscore query either',
    });

    await expect(
      fixture!.repos.messages.searchMessages({
        query: 'alpha_omega',
        projectId: fixture!.projectA.id,
        limit: 10,
      }),
    ).resolves.toHaveLength(0);
  });
});
