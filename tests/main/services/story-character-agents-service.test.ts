// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createPostgresTestDb } from '../db/postgres-test-db';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-story-agents-service-${crypto.randomUUID()}`);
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

describe('story character agents service', () => {
  it('lists and updates project-scoped character agent configuration', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });
      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка из квартиры напротив.',
      });

      await expect(
        fixture.backend.services.storyCharacterAgents.listCharacterAgents({
          projectId: project.id,
        }),
      ).resolves.toEqual([
        expect.objectContaining({
          id: null,
          projectId: project.id,
          entityId: anna.id,
          refSlug: 'CH_ANNA_1',
          characterName: 'Анна',
          enabled: false,
          displayName: 'Анна',
          publicPersona: '',
          goals: [],
          boundaries: [],
        }),
      ]);
      expect(
        await fixture.backend.services.storyCharacterAgents.listCharacterAgents({
          projectId: project.id,
        }),
      ).toEqual([expect.not.objectContaining({ privateNotes: expect.any(String) })]);

      const updated = await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.id,
        entityId: anna.id,
        config: {
          enabled: true,
          displayName: 'Анна',
          publicPersona: 'Мягкая, но внимательная.',
          privateNotes: 'SECRET_SERVICE_NOTE хранит старое письмо.',
          goals: ['не выдать тревогу'],
          boundaries: ['не раскрывать письмо'],
        },
      });

      expect(updated).toMatchObject({
        projectId: project.id,
        entityId: anna.id,
        refSlug: 'CH_ANNA_1',
        characterName: 'Анна',
        enabled: true,
        displayName: 'Анна',
        publicPersona: 'Мягкая, но внимательная.',
        privateNotes: 'SECRET_SERVICE_NOTE хранит старое письмо.',
        goals: ['не выдать тревогу'],
        boundaries: ['не раскрывать письмо'],
      });
      await expect(
        fixture.backend.services.storyCharacterAgents.listCharacterAgents({
          projectId: project.id,
        }),
      ).resolves.toEqual([
        expect.objectContaining({
          id: updated.id,
          refSlug: 'CH_ANNA_1',
          enabled: true,
          publicPersona: 'Мягкая, но внимательная.',
        }),
      ]);
      await expect(
        fixture.backend.services.storyCharacterAgents.listCharacterAgents({
          projectId: project.id,
        }),
      ).resolves.toEqual([expect.not.objectContaining({ privateNotes: expect.any(String) })]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects legacy character entities without ref slugs', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Старая история',
        type: 'interactive-story',
        tags: [],
      });

      await fixture.backend.db
        .insertInto('story_entities')
        .values({
          id: 'legacy-character',
          project_id: project.id,
          kind_id: 'character',
          label: 'Старый персонаж',
          summary: '',
          visibility: 'assistant-visible',
          status: 'active',
          attributes_json: {},
          created_at: '2026-05-25T10:00:00.000Z',
          updated_at: '2026-05-25T10:00:00.000Z',
        })
        .execute();

      await expect(
        fixture.backend.services.storyCharacterAgents.listCharacterAgents({
          projectId: project.id,
        }),
      ).rejects.toThrow(/ref_slug/i);
    } finally {
      await fixture.cleanup();
    }
  });
});
