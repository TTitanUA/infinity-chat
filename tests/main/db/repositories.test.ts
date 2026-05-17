// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createTemporaryDb } from './test-db';

async function createMigratedRepositories() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);

  return {
    ...temporaryDb,
    repos: createRepositories(temporaryDb.connection.db),
  };
}

describe('database repositories', () => {
  it('persists app settings as JSON', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      await repos.appSettings.set('locale', { value: 'ru' });

      await expect(repos.appSettings.get('locale')).resolves.toEqual({ value: 'ru' });
    } finally {
      await cleanup();
    }
  });

  it('rejects app settings values that are not JSON-serializable', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      await expect(repos.appSettings.set('bad', undefined)).rejects.toThrow(
        /JSON-serializable/i,
      );
    } finally {
      await cleanup();
    }
  });

  it('creates providers, models, projects, and sessions', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Mock Provider',
        kind: 'mock',
      });
      const model = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Mock Chat',
        modelType: 'chat',
        supportsStreaming: true,
      });
      const project = await repos.projects.createProject({
        title: 'Chat Project',
        type: 'chat',
        tags: ['test', 'chat'],
        providerId: provider.id,
        chatModelId: model.id,
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      const projects = await repos.projects.listProjects();
      const sessions = await repos.sessions.listSessions(project.id);

      expect(model.supports_streaming).toBe(1);
      expect(projects).toHaveLength(1);
      expect(projects[0]).toMatchObject({
        id: project.id,
        provider_id: provider.id,
        chat_model_id: model.id,
      });
      expect(sessions).toEqual([session]);
    } finally {
      await cleanup();
    }
  });

  it('appends messages, returns recent messages ascending, and finds them through FTS', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Search Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      const firstMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'пожалуйста найди это сообщение',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'нашел нужное сообщение',
      });

      const recentMessages = await repos.messages.listRecentMessages(session.id, 2);
      const searchResults = await repos.messages.searchMessages({
        projectId: project.id,
        query: 'найди',
      });

      expect(firstMessage.order_index).toBe(0);
      expect(secondMessage.order_index).toBe(1);
      expect(recentMessages).toEqual([firstMessage, secondMessage]);
      expect(searchResults).toHaveLength(1);
      expect(searchResults[0]?.content).toContain('найди');
    } finally {
      await cleanup();
    }
  });

  it('updates session message timestamps when appending messages', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Timestamp Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'first message',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'second message',
      });
      const updatedSession = await repos.sessions.getSession(session.id);

      expect(updatedSession?.last_message_at).toBe(secondMessage.created_at);
      expect(updatedSession?.updated_at).toBe(secondMessage.created_at);
    } finally {
      await cleanup();
    }
  });

  it('rejects invalid message query limits', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Limit Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await expect(repos.messages.listRecentMessages(session.id, -1)).rejects.toThrow(RangeError);
      await expect(
        repos.messages.searchMessages({
          query: 'x',
          limit: -1,
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await cleanup();
    }
  });
});
