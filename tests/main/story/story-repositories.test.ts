// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createRepositories } from '@main/db/repositories';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createStoryRepositories } from '@main/story/story-repositories';
import { createPostgresTestDb } from '../db/postgres-test-db';

describe('Story repositories', () => {
  it('stores project-scoped entities, events, event links, and relations', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const { project, defaultSession } = await repos.projects.createChatProjectWithDefaultSession({
        title: 'Серебряный город',
        type: 'roleplay',
        tags: ['rp'],
        defaultSessionTitle: 'Глава первая',
      });
      const message = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: defaultSession.id,
        role: 'assistant',
        content: 'Алиса встретила Орден у Северных ворот.',
      });

      const alice = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'character',
        label: 'Алиса',
        summary: 'Следопытка, которая ищет пропавший караван.',
        visibility: 'assistant-visible',
        attributes: { origin: 'Север' },
      });
      const order = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'faction',
        label: 'Орден стекла',
        summary: 'Тайная фракция архивистов.',
      });
      const event = await storyRepos.events.create({
        projectId: project.id,
        sessionId: defaultSession.id,
        sceneKey: 'gate',
        storyTime: 'утро первого дня',
        summary: 'Алиса договорилась о встрече с Орденом у Северных ворот.',
        sourceMessageId: message.id,
        attributes: { mood: 'tense' },
        entityLinks: [
          { entityId: alice.id, role: 'protagonist' },
          { entityId: order.id, role: 'counterparty' },
        ],
      });
      const relation = await storyRepos.relations.create({
        projectId: project.id,
        sourceEntityId: alice.id,
        targetEntityId: order.id,
        relationType: 'owes-favor',
        reachJson: { all: true, holders: [] },
        attributes: { reason: 'saved-archive' },
      });

      await repos.projects.createProject({
        title: 'Другой мир',
        type: 'roleplay',
        tags: [],
      });

      await expect(storyRepos.entities.listByProject(project.id)).resolves.toEqual([
        expect.objectContaining({
          id: alice.id,
          project_id: project.id,
          kind_id: 'character',
          label: 'Алиса',
          ref_slug: 'CH_ALISA_1',
          attributes_json: { origin: 'Север' },
        }),
        expect.objectContaining({
          id: order.id,
          project_id: project.id,
          kind_id: 'faction',
          label: 'Орден стекла',
          ref_slug: 'GR_ORDEN_STEKLA_1',
        }),
      ]);
      await expect(storyRepos.events.listByProject(project.id)).resolves.toEqual([
        expect.objectContaining({
          id: event.id,
          project_id: project.id,
          session_id: defaultSession.id,
          source_message_id: message.id,
          entity_links: expect.arrayContaining([
            expect.objectContaining({ entity_id: alice.id, role: 'protagonist' }),
            expect.objectContaining({ entity_id: order.id, role: 'counterparty' }),
          ]),
        }),
      ]);
      const events = await storyRepos.events.listByProject(project.id);
      expect(events[0]?.entity_links).toHaveLength(2);
      await expect(storyRepos.relations.listByProject(project.id)).resolves.toEqual([
        expect.objectContaining({
          id: relation.id,
          project_id: project.id,
          source_entity_id: alice.id,
          target_entity_id: order.id,
          relation_type: 'owes-favor',
          reach_json: { all: true, holders: [] },
          attributes_json: { reason: 'saved-archive' },
        }),
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects story links and relations that cross project boundaries', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const projectA = await repos.projects.createProject({
        title: 'Мир A',
        type: 'roleplay',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Мир B',
        type: 'roleplay',
        tags: [],
      });
      const sessionB = await repos.sessions.createSession({
        projectId: projectB.id,
        title: 'Сцена B',
      });
      const messageB = await repos.messages.appendMessage({
        projectId: projectB.id,
        sessionId: sessionB.id,
        role: 'assistant',
        content: 'Сообщение из другого мира.',
      });
      const entityA = await storyRepos.entities.create({
        projectId: projectA.id,
        kindId: 'character',
        label: 'Мира',
      });
      const entityB = await storyRepos.entities.create({
        projectId: projectB.id,
        kindId: 'location',
        label: 'Башня',
      });

      await expect(
        storyRepos.events.create({
          projectId: projectA.id,
          sessionId: sessionB.id,
          summary: 'Событие пытается использовать чужую сессию.',
        }),
      ).rejects.toThrow(/story_events\.session_id project mismatch/i);

      await expect(
        storyRepos.events.create({
          projectId: projectA.id,
          summary: 'Событие пытается использовать чужое сообщение.',
          sourceMessageId: messageB.id,
        }),
      ).rejects.toThrow(/story_events\.source_message_id project mismatch/i);

      await expect(
        storyRepos.events.create({
          projectId: projectA.id,
          summary: 'Событие пытается связать чужую сущность.',
          entityLinks: [{ entityId: entityB.id, role: 'mentioned' }],
        }),
      ).rejects.toThrow(/story_event_entities\.entity_id project mismatch/i);

      await expect(
        storyRepos.relations.create({
          projectId: projectA.id,
          sourceEntityId: entityA.id,
          targetEntityId: entityB.id,
          relationType: 'knows',
        }),
      ).rejects.toThrow(/story_relations\.target_entity_id project mismatch/i);

      await expect(
        storyRepos.relations.create({
          projectId: projectA.id,
          sourceEntityId: entityB.id,
          targetEntityId: entityA.id,
          relationType: 'knows',
        }),
      ).rejects.toThrow(/story_relations\.source_entity_id project mismatch/i);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('allocates collision-safe ref slugs for entities created through the legacy repository', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Мир повторов',
        type: 'roleplay',
        tags: [],
      });

      const first = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'character',
        label: 'Алиса',
      });
      const second = await storyRepos.entities.create({
        projectId: project.id,
        kindId: 'character',
        label: 'Алиса',
      });

      expect(first.ref_slug).toBe('CH_ALISA_1');
      expect(second.ref_slug).toBe('CH_ALISA_2');
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('retries ref slug allocation when concurrent legacy entity creates collide', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const storyRepos = createStoryRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Мир старых гонок',
        type: 'roleplay',
        tags: [],
      });

      const entities = await Promise.all(
        Array.from({ length: 8 }, () =>
          storyRepos.entities.create({
            projectId: project.id,
            kindId: 'character',
            label: 'Алиса',
          }),
        ),
      );

      expect(new Set(entities.map((entity) => entity.ref_slug)).size).toBe(entities.length);
      expect(entities.map((entity) => entity.ref_slug).sort()).toEqual([
        'CH_ALISA_1',
        'CH_ALISA_2',
        'CH_ALISA_3',
        'CH_ALISA_4',
        'CH_ALISA_5',
        'CH_ALISA_6',
        'CH_ALISA_7',
        'CH_ALISA_8',
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
