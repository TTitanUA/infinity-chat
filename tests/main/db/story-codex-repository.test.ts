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
        reachJson: { all: true, holders: [] },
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
        reachJson: { all: false, holders: [] },
        attributes: { tension: 'low' },
      });

      expect(updatedEntity).toMatchObject({
        id: anna.id,
        ref_slug: 'CH_ANNA_1',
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
        reach_json: { all: false, holders: [] },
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

  it('round-trips per-attribute visibility overrides and profile field default visibility', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тайны',
        type: 'interactive-story',
        tags: [],
      });

      // Profile-field default visibility persists and reads back.
      const [field] = await repos.storyProfileFields.upsertFields({
        projectId: project.id,
        fields: [
          {
            kindId: 'character',
            key: 'fears',
            label: 'Страхи',
            description: '',
            fieldType: 'tag_list',
            valueFormat: 'compact_tags',
            storagePath: 'attributes.fears',
            isSystem: false,
            isEnabled: true,
            isRequired: false,
            includeInContext: true,
            defaultVisibility: 'private',
            sortOrder: 160,
            promptHint: '',
            settings: {},
          },
        ],
      });

      expect(field).toMatchObject({ key: 'fears', default_visibility: 'private' });

      const listed = await repos.storyProfileFields.listFields({
        projectId: project.id,
        kindId: 'character',
      });

      expect(listed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'fears', default_visibility: 'private' }),
        ]),
      );

      // Entity per-attribute override map persists on create and on update.
      const created = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Тень',
        attributes: { role: 'агент' },
        attributeVisibility: { role: 'private' },
      });

      expect(created.attribute_visibility_json).toEqual({ role: 'private' });

      const updated = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: created.id,
        attributeVisibility: { role: 'public', fears: 'private' },
      });

      expect(updated.attribute_visibility_json).toEqual({ role: 'public', fears: 'private' });

      // Defaults to an empty map when never set.
      const plain = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Обычный',
      });

      expect(plain.attribute_visibility_json).toEqual({});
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

  it('generates project-scoped ref slugs and keeps them stable on rename', async () => {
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

      const firstAnna = await repos.storyCodex.createEntity({
        projectId: projectA.id,
        kindId: 'character',
        label: 'Анна',
      });
      const secondAnna = await repos.storyCodex.createEntity({
        projectId: projectA.id,
        kindId: 'character',
        label: 'Анна!',
      });
      const otherProjectAnna = await repos.storyCodex.createEntity({
        projectId: projectB.id,
        kindId: 'character',
        label: 'Анна',
      });
      const renamed = await repos.storyCodex.updateEntity({
        projectId: projectA.id,
        id: firstAnna.id,
        label: 'Мария',
      });

      expect(firstAnna.ref_slug).toBe('CH_ANNA_1');
      expect(secondAnna.ref_slug).toBe('CH_ANNA_2');
      expect(otherProjectAnna.ref_slug).toBe('CH_ANNA_1');
      expect(renamed.ref_slug).toBe('CH_ANNA_1');
      await expect(repos.storyCodex.listEntities({ projectId: projectA.id })).resolves.toEqual([
        expect.objectContaining({ id: secondAnna.id, ref_slug: 'CH_ANNA_2' }),
        expect.objectContaining({ id: firstAnna.id, label: 'Мария', ref_slug: 'CH_ANNA_1' }),
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('builds character ref slugs from the name attribute, not a role-style label', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Деревня',
        type: 'interactive-story',
        tags: [],
      });

      const maks = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Лидер компании',
        attributes: { name: 'Макс', role: 'лидер компании' },
      });
      const secondMaks = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Владелец магазина',
        attributes: { name: 'Макс' },
      });
      const roleOnly = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Дедушка',
      });

      // Реф строится от имени (Макс), а не от роли-метки (Лидер компании).
      expect(maks.ref_slug).toBe('CH_MAKS_1');
      // Одинаковые имена разводятся числовым суффиксом.
      expect(secondMaks.ref_slug).toBe('CH_MAKS_2');
      // Без имени откатываемся к label.
      expect(roleOnly.ref_slug).toBe('CH_DEDUSHKA_1');
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('retries ref slug allocation when concurrent entity creates collide', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Мир гонок',
        type: 'interactive-story',
        tags: [],
      });

      const entities = await Promise.all(
        Array.from({ length: 8 }, () =>
          repos.storyCodex.createEntity({
            projectId: project.id,
            kindId: 'character',
            label: 'Анна',
          }),
        ),
      );

      expect(new Set(entities.map((entity) => entity.ref_slug)).size).toBe(entities.length);
      expect(entities.map((entity) => entity.ref_slug).sort()).toEqual([
        'CH_ANNA_1',
        'CH_ANNA_2',
        'CH_ANNA_3',
        'CH_ANNA_4',
        'CH_ANNA_5',
        'CH_ANNA_6',
        'CH_ANNA_7',
        'CH_ANNA_8',
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
