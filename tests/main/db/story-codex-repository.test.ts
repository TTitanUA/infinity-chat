// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

describe('story codex repository', () => {
  it('creates, updates, links, and archives project-scoped codex records', async () => {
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

      await expect(repos.storyCodex.listEntityKinds()).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'character', label: 'Character' }),
          expect.objectContaining({ id: 'location', label: 'Location' }),
        ]),
      );

      const anna = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка из квартиры напротив.',
        visibility: 'assistant-visible',
        attributes: { voice: 'quiet' },
      });
      const player = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Игрок',
      });
      const event = await repos.storyCodex.createEvent({
        projectId: project.id,
        summary: 'Анна поставила чай на стол.',
        entityLinks: [{ entityId: anna.id, role: 'participant' }],
      });
      const relation = await repos.storyCodex.createRelation({
        projectId: project.id,
        sourceEntityId: anna.id,
        targetEntityId: player.id,
        relationType: 'neighbor',
        strength: 2,
        visibility: 'assistant-visible',
      });

      const updatedEntity = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: anna.id,
        summary: 'Соседка, которая замечает детали.',
        attributes: { voice: 'warm' },
      });
      const updatedEvent = await repos.storyCodex.updateEvent({
        projectId: project.id,
        id: event.id,
        storyTime: 'утро',
        entityLinks: [
          { entityId: anna.id, role: 'participant' },
          { entityId: player.id, role: 'observer' },
        ],
      });
      const updatedRelation = await repos.storyCodex.updateRelation({
        projectId: project.id,
        id: relation.id,
        strength: 3,
        attributes: { tension: 'low' },
      });

      expect(updatedEntity).toMatchObject({
        id: anna.id,
        summary: 'Соседка, которая замечает детали.',
        attributes_json: { voice: 'warm' },
      });
      expect(updatedEvent.entity_links).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ entity_id: anna.id, role: 'participant' }),
          expect.objectContaining({ entity_id: player.id, role: 'observer' }),
        ]),
      );
      expect(updatedRelation).toMatchObject({
        id: relation.id,
        strength: 3,
        attributes_json: { tension: 'low' },
      });

      await repos.storyCodex.archiveEntity({ projectId: project.id, id: player.id });
      await repos.storyCodex.archiveEvent({ projectId: project.id, id: event.id });
      await repos.storyCodex.archiveRelation({ projectId: project.id, id: relation.id });

      await expect(repos.storyCodex.listEntities({ projectId: project.id })).resolves.toEqual([
        expect.objectContaining({ id: anna.id }),
      ]);
      await expect(
        repos.storyCodex.listEntities({ projectId: project.id, includeArchived: true }),
      ).resolves.toEqual([
        expect.objectContaining({ id: anna.id }),
        expect.objectContaining({ id: player.id, status: 'archived' }),
      ]);
      await expect(repos.storyCodex.listEvents({ projectId: project.id })).resolves.toEqual([]);
      await expect(repos.storyCodex.listRelations({ projectId: project.id })).resolves.toEqual([]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects relation and event links that cross project boundaries', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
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
      const anna = await repos.storyCodex.createEntity({
        projectId: projectA.id,
        kindId: 'character',
        label: 'Анна',
      });
      const mira = await repos.storyCodex.createEntity({
        projectId: projectB.id,
        kindId: 'character',
        label: 'Мира',
      });

      await expect(
        repos.storyCodex.createEvent({
          projectId: projectA.id,
          summary: 'Событие с чужой сущностью.',
          entityLinks: [{ entityId: mira.id, role: 'participant' }],
        }),
      ).rejects.toThrow(/story_event_entities\.entity_id project mismatch/i);
      await expect(
        repos.storyCodex.createRelation({
          projectId: projectA.id,
          sourceEntityId: anna.id,
          targetEntityId: mira.id,
          relationType: 'knows',
        }),
      ).rejects.toThrow(/story_relations\.target_entity_id project mismatch/i);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
