// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createPostgresTestDb } from '../db/postgres-test-db';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-story-codex-service-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({
    postgresPool: postgres.pool,
    userDataPath,
  });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('story codex service', () => {
  it('manages entities, events, and relations for interactive story projects', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });

      await expect(fixture.backend.services.storyCodex.listEntityKinds()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'character' })]),
      );

      const anna = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        name: '  Анна  ',
        summary: '  Соседка из квартиры напротив.  ',
      });
      const player = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        name: 'Игрок',
      });
      const event = await fixture.backend.services.storyCodex.createEvent({
        projectId: project.id,
        summary: 'Анна поставила чай на стол.',
        entityLinks: [{ entityId: anna.id, role: 'participant' }],
      });
      const relation = await fixture.backend.services.storyCodex.createRelation({
        projectId: project.id,
        sourceEntityId: anna.id,
        targetEntityId: player.id,
        relationType: 'neighbor',
      });

      expect(anna).toMatchObject({
        projectId: project.id,
        kindId: 'character',
        name: 'Анна',
        summary: 'Соседка из квартиры напротив.',
        visibility: 'assistant-visible',
        status: 'active',
      });
      await expect(
        fixture.backend.services.storyCodex.updateEntity({
          projectId: project.id,
          id: anna.id,
          summary: 'Соседка, которая замечает детали.',
        }),
      ).resolves.toMatchObject({ id: anna.id, summary: 'Соседка, которая замечает детали.' });
      await expect(
        fixture.backend.services.storyCodex.updateEvent({
          projectId: project.id,
          id: event.id,
          storyTime: 'утро',
          entityLinks: [
            { entityId: anna.id, role: 'participant' },
            { entityId: player.id, role: 'observer' },
          ],
        }),
      ).resolves.toMatchObject({
        id: event.id,
        storyTime: 'утро',
        entityLinks: expect.arrayContaining([
          expect.objectContaining({ entityId: player.id, role: 'observer' }),
        ]),
      });
      await expect(
        fixture.backend.services.storyCodex.updateRelation({
          projectId: project.id,
          id: relation.id,
          strength: 2,
        }),
      ).resolves.toMatchObject({ id: relation.id, strength: 2 });

      await fixture.backend.services.storyCodex.archiveRelation({
        projectId: project.id,
        id: relation.id,
      });
      await expect(
        fixture.backend.services.storyCodex.listRelations({ projectId: project.id }),
      ).resolves.toEqual([]);
      await expect(
        fixture.backend.services.storyCodex.listRelations({
          projectId: project.id,
          includeArchived: true,
        }),
      ).resolves.toEqual([expect.objectContaining({ id: relation.id, status: 'archived' })]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects non-story projects and missing entity references', async () => {
    const fixture = await createBackendFixture();

    try {
      const chatProject = await fixture.backend.repositories.projects.createProject({
        title: 'Обычный чат',
        type: 'chat',
        tags: [],
      });
      const storyProject = await fixture.backend.repositories.projects.createProject({
        title: 'История',
        type: 'interactive-story',
        tags: [],
      });
      const anna = await fixture.backend.services.storyCodex.createEntity({
        projectId: storyProject.id,
        kindId: 'character',
        name: 'Анна',
      });

      await expect(
        fixture.backend.services.storyCodex.listEntities({ projectId: chatProject.id }),
      ).rejects.toThrow(/интерактивной историей/i);
      await expect(
        fixture.backend.services.storyCodex.createRelation({
          projectId: storyProject.id,
          sourceEntityId: anna.id,
          targetEntityId: 'missing-entity',
          relationType: 'neighbor',
        }),
      ).rejects.toThrow(/Сущность недоступна/i);
      await fixture.backend.services.storyCodex.archiveEntity({
        projectId: storyProject.id,
        id: anna.id,
      });
      await expect(
        fixture.backend.services.storyCodex.createEvent({
          projectId: storyProject.id,
          summary: 'Событие с архивной сущностью.',
          entityLinks: [{ entityId: anna.id, role: 'participant' }],
        }),
      ).rejects.toThrow(/Сущность недоступна/i);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects event session and source message references from another project', async () => {
    const fixture = await createBackendFixture();

    try {
      const projectA = await fixture.backend.repositories.projects.createProject({
        title: 'История A',
        type: 'interactive-story',
        tags: [],
      });
      const projectB = await fixture.backend.repositories.projects.createProject({
        title: 'История B',
        type: 'interactive-story',
        tags: [],
      });
      const sessionB = await fixture.backend.repositories.sessions.createSession({
        projectId: projectB.id,
        title: 'Сцена B',
      });
      const messageB = await fixture.backend.repositories.messages.appendMessage({
        projectId: projectB.id,
        sessionId: sessionB.id,
        role: 'assistant',
        content: 'Чужая сцена.',
      });
      const eventA = await fixture.backend.services.storyCodex.createEvent({
        projectId: projectA.id,
        summary: 'Событие A.',
      });

      await expect(
        fixture.backend.services.storyCodex.createEvent({
          projectId: projectA.id,
          sessionId: sessionB.id,
          summary: 'Событие с чужой сценой.',
        }),
      ).rejects.toThrow(/Сессия недоступна/i);
      await expect(
        fixture.backend.services.storyCodex.createEvent({
          projectId: projectA.id,
          sourceMessageId: messageB.id,
          summary: 'Событие с чужим сообщением.',
        }),
      ).rejects.toThrow(/Сообщение недоступно/i);
      await expect(
        fixture.backend.services.storyCodex.updateEvent({
          projectId: projectA.id,
          id: eventA.id,
          sessionId: sessionB.id,
        }),
      ).rejects.toThrow(/Сессия недоступна/i);
      await expect(
        fixture.backend.services.storyCodex.updateEvent({
          projectId: projectA.id,
          id: eventA.id,
          sourceMessageId: messageB.id,
        }),
      ).rejects.toThrow(/Сообщение недоступно/i);
    } finally {
      await fixture.cleanup();
    }
  });
});
