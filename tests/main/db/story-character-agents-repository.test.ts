// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createStoryRepositories } from '@main/story/story-repositories';
import { createPostgresTestDb } from './postgres-test-db';

describe('story character agents repository', () => {
  it('stores character-linked agent config and branch-linked run records', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Утро',
      });
      const anna = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'character',
        name: 'Анна',
        summary: 'Соседка, которая замечает слишком многое.',
        visibility: 'assistant-visible',
      });
      const yard = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'location',
        name: 'Двор',
      });
      const userMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Я здороваюсь с Анной.',
      });
      const assistantMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Анна отвечает тихим кивком.',
      });

      const config = await repos.storyCharacterAgents.upsertConfig({
        projectId: project.id,
        entityId: anna.id,
        config: {
          enabled: true,
          displayName: 'Анна',
          publicPersona: 'Теплая, наблюдательная соседка.',
          privateNotes: 'SECRET_ANNA_FEAR боится потерять квартиру.',
          goals: ['понять, можно ли доверять игроку'],
          boundaries: ['не рассказывать секрет сразу'],
        },
      });
      const listed = await repos.storyCharacterAgents.listByProject(project.id);
      const enabled = await repos.storyCharacterAgents.listEnabledByEntityIds({
        projectId: project.id,
        entityIds: [anna.id, yard.id],
      });
      const run = await repos.storyCharacterAgents.createRun({
        turnRunId: 'turn-run-1',
        projectId: project.id,
        sessionId: session.id,
        agentId: config.id,
        entityId: anna.id,
        userMessageId: userMessage.id,
        narratorAssistantMessageId: null,
        status: 'ok',
        sanitizedIntent: {
          entityId: anna.id,
          displayName: 'Анна',
          status: 'ok',
          publicIntent: 'Ответить осторожно.',
          speech: 'Доброе утро.',
          action: 'Ставит чашку на подоконник.',
          visibleEmotion: 'настороженная теплота',
          publicConstraints: ['не раскрывать секрет'],
        },
        trace: { redacted: true },
        error: null,
      });

      await repos.storyCharacterAgents.attachNarratorAssistantMessage({
        runIds: [run.id],
        narratorAssistantMessageId: assistantMessage.id,
      });

      expect(config).toMatchObject({
        project_id: project.id,
        entity_id: anna.id,
        enabled: true,
        display_name: 'Анна',
        public_persona: 'Теплая, наблюдательная соседка.',
        private_notes: 'SECRET_ANNA_FEAR боится потерять квартиру.',
        goals_json: ['понять, можно ли доверять игроку'],
        boundaries_json: ['не рассказывать секрет сразу'],
      });
      expect(listed).toEqual([
        expect.objectContaining({
          entity_id: anna.id,
          character_name: 'Анна',
          character_summary: 'Соседка, которая замечает слишком многое.',
          enabled: true,
          private_notes: 'SECRET_ANNA_FEAR боится потерять квартиру.',
        }),
      ]);
      expect(enabled).toEqual([
        expect.objectContaining({
          id: config.id,
          entity_id: anna.id,
          private_notes: 'SECRET_ANNA_FEAR боится потерять квартиру.',
        }),
      ]);
      await expect(
        repos.storyCharacterAgents.listRunsForAssistantMessage(assistantMessage.id),
      ).resolves.toEqual([
        expect.objectContaining({
          id: run.id,
          narrator_assistant_message_id: assistantMessage.id,
          sanitized_intent_json: expect.objectContaining({
            publicIntent: 'Ответить осторожно.',
          }),
          trace_json: { redacted: true },
        }),
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects non-character and cross-project agent configuration', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const projectA = await repos.projects.createProject({
        title: 'Мир A',
        type: 'interactive-story',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Мир B',
        type: 'interactive-story',
        tags: [],
      });
      const location = await storyRepos.entities.create({
        projectId: projectA.id,
        kindId: 'location',
        name: 'Кухня',
      });
      const otherCharacter = await storyRepos.entities.create({
        projectId: projectB.id,
        kindId: 'character',
        name: 'Мира',
      });

      await expect(
        repos.storyCharacterAgents.upsertConfig({
          projectId: projectA.id,
          entityId: location.id,
          config: { enabled: true, displayName: 'Кухня' },
        }),
      ).rejects.toThrow(/character entity/i);

      await expect(
        repos.storyCharacterAgents.upsertConfig({
          projectId: projectA.id,
          entityId: otherCharacter.id,
          config: { enabled: true, displayName: 'Мира' },
        }),
      ).rejects.toThrow(/character entity/i);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects out-of-scope run records and cascades narrator branch deletion', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена A',
      });
      const sessionB = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена B',
      });
      const anna = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'character',
        name: 'Анна',
      });
      const config = await repos.storyCharacterAgents.upsertConfig({
        projectId: project.id,
        entityId: anna.id,
        config: { enabled: true, displayName: 'Анна' },
      });
      const userA = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: sessionA.id,
        role: 'user',
        content: 'Сцена A user.',
      });
      const assistantA = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: sessionA.id,
        role: 'assistant',
        content: 'Сцена A assistant.',
      });
      const userB = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: sessionB.id,
        role: 'user',
        content: 'Сцена B user.',
      });
      const assistantB = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: sessionB.id,
        role: 'assistant',
        content: 'Сцена B assistant.',
      });
      const validRunInput = {
        turnRunId: 'turn-run-2',
        projectId: project.id,
        sessionId: sessionA.id,
        agentId: config.id,
        entityId: anna.id,
        userMessageId: userA.id,
        narratorAssistantMessageId: assistantA.id,
        status: 'ok' as const,
        sanitizedIntent: {
          entityId: anna.id,
          displayName: 'Анна',
          status: 'ok' as const,
          publicIntent: 'Ответить спокойно.',
          speech: null,
          action: null,
          visibleEmotion: null,
          publicConstraints: [],
        },
        trace: { redacted: true },
        error: null,
      };

      await expect(
        repos.storyCharacterAgents.createRun({
          ...validRunInput,
          userMessageId: userB.id,
        }),
      ).rejects.toThrow(/user_message_id project mismatch/i);
      await expect(
        repos.storyCharacterAgents.createRun({
          ...validRunInput,
          narratorAssistantMessageId: userA.id,
        }),
      ).rejects.toThrow(/narrator_assistant_message_id project mismatch/i);
      await expect(
        repos.storyCharacterAgents.createRun({
          ...validRunInput,
          narratorAssistantMessageId: assistantB.id,
        }),
      ).rejects.toThrow(/narrator_assistant_message_id project mismatch/i);

      const run = await repos.storyCharacterAgents.createRun(validRunInput);
      await expect(
        repos.storyCharacterAgents.listRunsForAssistantMessage(assistantA.id),
      ).resolves.toEqual([expect.objectContaining({ id: run.id })]);

      await repos.messages.deleteMessage({ id: assistantA.id, sessionId: sessionA.id });

      await expect(
        repos.storyCharacterAgents.listRunsForAssistantMessage(assistantA.id),
      ).resolves.toEqual([]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
