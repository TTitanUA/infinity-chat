// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createStoryCodexService } from '@main/services/story-codex-service';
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
  it('indexes story entities and events through the optional semantic indexer', async () => {
    const fixture = await createBackendFixture();
    const storyCanonSemanticIndexer = {
      upsertEntity: vi.fn(async () => undefined),
      upsertEvent: vi.fn(async () => undefined),
      deleteEntity: vi.fn(async () => undefined),
      deleteEvent: vi.fn(async () => undefined),
    };
    const service = createStoryCodexService(fixture.backend.repositories, {
      storyCanonSemanticIndexer,
    });

    try {
      const indexingLockSpy = vi.spyOn(
        fixture.backend.repositories.projects,
        'withProjectIndexingLock',
      );
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });

      const entity = await service.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Анна',
      });
      const event = await service.createEvent({
        projectId: project.id,
        summary: 'Анна поставила чай на стол.',
      });
      await service.updateEntity({
        projectId: project.id,
        id: entity.id,
        summary: 'Обновлённая сводка.',
      });
      await service.updateEvent({
        projectId: project.id,
        id: event.id,
        status: 'draft',
      });
      await service.archiveEntity({ projectId: project.id, id: entity.id });
      await service.archiveEvent({ projectId: project.id, id: event.id });

      expect(storyCanonSemanticIndexer.upsertEntity).toHaveBeenCalledWith(
        expect.objectContaining({ id: entity.id, label: 'Анна' }),
      );
      expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledWith(
        expect.objectContaining({ id: event.id, summary: 'Анна поставила чай на стол.' }),
      );
      expect(storyCanonSemanticIndexer.deleteEntity).toHaveBeenCalledWith(entity.id);
      expect(storyCanonSemanticIndexer.deleteEvent).toHaveBeenCalledWith(event.id);
      expect(indexingLockSpy).toHaveBeenCalledWith(project.id, expect.any(Function));
    } finally {
      await fixture.cleanup();
    }
  });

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
        label: '  Анна  ',
        summary: '  Соседка из квартиры напротив.  ',
      });
      const player = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Игрок',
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
        refSlug: 'CH_ANNA_1',
        label: 'Анна',
        summary: 'Соседка из квартиры напротив.',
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
          reachJson: { all: false, holders: [] },
        }),
      ).resolves.toMatchObject({ id: relation.id, reachJson: { all: false, holders: [] } });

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

  it('creates entities with 300-character labels without exceeding the refSlug DTO max', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Тихий двор',
        type: 'interactive-story',
        tags: [],
      });

      const entity = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'А'.repeat(300),
      });

      expect(entity.label).toHaveLength(300);
      expect(entity.refSlug).toHaveLength(160);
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
        label: 'Анна',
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

  it('authors and clears per-side starting attitudes as durable L2 sentiment', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Семейная история',
        type: 'interactive-story',
        tags: [],
      });
      // Authoring has no active session; project-scope L2 still needs a provenance session.
      await fixture.backend.repositories.sessions.createSession({
        projectId: project.id,
        title: 'Сцена 1',
      });

      const anna = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Алина',
      });
      const kolya = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Коля',
      });

      const seeded = await fixture.backend.services.storyCodex.authorRelationPerspective({
        projectId: project.id,
        holderEntityId: anna.id,
        targetEntityId: kolya.id,
        summary: '  Опекает младшего брата.  ',
        band: 2,
      });

      expect(seeded).toMatchObject({
        holderEntityId: anna.id,
        targetEntityId: kolya.id,
        kind: 'sentiment',
        stateKey: 'baseline',
        source: 'manual',
        value: expect.objectContaining({ summary: 'Опекает младшего брата.', band: 2 }),
      });

      await expect(
        fixture.backend.services.storyCodex.listEntityPerspectives({
          projectId: project.id,
          entityId: kolya.id,
        }),
      ).resolves.toEqual([
        expect.objectContaining({ holderEntityId: anna.id, targetEntityId: kolya.id }),
      ]);

      // Empty summary clears the authored baseline and reports nothing persisted.
      await expect(
        fixture.backend.services.storyCodex.authorRelationPerspective({
          projectId: project.id,
          holderEntityId: anna.id,
          targetEntityId: kolya.id,
          summary: '   ',
          band: null,
        }),
      ).resolves.toBeNull();
      await expect(
        fixture.backend.services.storyCodex.listEntityPerspectives({
          projectId: project.id,
          entityId: kolya.id,
        }),
      ).resolves.toEqual([]);

      // Both parties must differ.
      await expect(
        fixture.backend.services.storyCodex.authorRelationPerspective({
          projectId: project.id,
          holderEntityId: anna.id,
          targetEntityId: anna.id,
          summary: 'сам с собой',
          band: 0,
        }),
      ).rejects.toThrow();
    } finally {
      await fixture.cleanup();
    }
  });

  describe('updateEntityPerspective / deleteEntityPerspective (Ф-perspectives-crud)', () => {
    it('edits a sentiment card by id: band updates polarity via the shared rule and appends the manual-edit evidence marker once', async () => {
      const fixture = await createBackendFixture();

      try {
        const project = await fixture.backend.repositories.projects.createProject({
          title: 'Тихий двор',
          type: 'interactive-story',
          tags: [],
        });
        await fixture.backend.repositories.sessions.createSession({
          projectId: project.id,
          title: 'Сцена 1',
        });
        const anna = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Алина',
        });
        const kolya = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Коля',
        });

        const seeded = await fixture.backend.services.storyCodex.authorRelationPerspective({
          projectId: project.id,
          holderEntityId: anna.id,
          targetEntityId: kolya.id,
          summary: 'Опекает младшего брата.',
          band: 2,
        });

        const edited = await fixture.backend.services.storyCodex.updateEntityPerspective({
          projectId: project.id,
          stateId: seeded!.id,
          summary: 'Начинает уставать опекать младшего брата.',
          band: -3,
        });

        expect(edited).toMatchObject({
          id: seeded!.id,
          kind: 'sentiment',
          source: 'manual',
          value: expect.objectContaining({
            summary: 'Начинает уставать опекать младшего брата.',
            band: -3,
            // band→polarity — то же правило, что buildStoryAuthoredSentimentValue (band/3, clamped).
            polarity: -1,
            evidence: ['Задано автором', 'Изменено автором'],
          }),
        });

        // Editing again does NOT duplicate the manual-edit marker.
        const editedAgain = await fixture.backend.services.storyCodex.updateEntityPerspective({
          projectId: project.id,
          stateId: seeded!.id,
          summary: 'Снова тёплые отношения.',
          band: 1,
        });

        expect(editedAgain.value.evidence).toEqual(['Задано автором', 'Изменено автором']);
        expect(editedAgain.value.band).toBe(1);
      } finally {
        await fixture.cleanup();
      }
    });

    it('edits a belief card by id: confidence updates, aboutAttribute stays untouched', async () => {
      const fixture = await createBackendFixture();

      try {
        const project = await fixture.backend.repositories.projects.createProject({
          title: 'Тихий двор',
          type: 'interactive-story',
          tags: [],
        });
        await fixture.backend.repositories.sessions.createSession({
          projectId: project.id,
          title: 'Сцена 1',
        });
        const anna = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Алина',
        });
        const kolya = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Коля',
        });

        const seeded = await fixture.backend.services.storyCodex.authorCharacterBelief({
          projectId: project.id,
          holderEntityId: anna.id,
          targetEntityId: kolya.id,
          aboutAttribute: 'role',
          summary: 'Он капитан корабля.',
          confidence: 0.6,
        });

        const edited = await fixture.backend.services.storyCodex.updateEntityPerspective({
          projectId: project.id,
          stateId: seeded!.id,
          summary: 'Она уверена: он капитан корабля.',
          confidence: 0.95,
        });

        expect(edited.value).toMatchObject({
          summary: 'Она уверена: он капитан корабля.',
          confidence: 0.95,
          // aboutAttribute — не в контракте updateEntityPerspective, правка его не трогает.
          aboutAttribute: 'role',
          evidence: ['Задано ассистентом карточки персонажа', 'Изменено автором'],
        });
      } finally {
        await fixture.cleanup();
      }
    });

    it('rejects an unknown state id for both update and delete', async () => {
      const fixture = await createBackendFixture();

      try {
        const project = await fixture.backend.repositories.projects.createProject({
          title: 'Тихий двор',
          type: 'interactive-story',
          tags: [],
        });

        await expect(
          fixture.backend.services.storyCodex.updateEntityPerspective({
            projectId: project.id,
            stateId: 'no-such-state',
            summary: 'что угодно',
          }),
        ).rejects.toThrow(/Перспектива не найдена/i);
        await expect(
          fixture.backend.services.storyCodex.deleteEntityPerspective({
            projectId: project.id,
            stateId: 'no-such-state',
          }),
        ).rejects.toThrow(/Перспектива не найдена/i);
      } finally {
        await fixture.cleanup();
      }
    });

    it('rejects volatile currentThought/drive states for both update and delete', async () => {
      const fixture = await createBackendFixture();

      try {
        const project = await fixture.backend.repositories.projects.createProject({
          title: 'Тихий двор',
          type: 'interactive-story',
          tags: [],
        });
        const session = await fixture.backend.repositories.sessions.createSession({
          projectId: project.id,
          title: 'Сцена 1',
        });
        const anna = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Алина',
        });

        const volatileState = await fixture.backend.repositories.storySubjective.upsertState({
          projectId: project.id,
          sessionId: session.id,
          holderEntityId: anna.id,
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'surface',
          value: {
            summary: 'Задумалась о завтрашнем дне.',
            evidence: [],
            confidence: 0.5,
            polarity: 0,
            band: null,
            details: {},
            aboutAttribute: null,
          },
        });

        await expect(
          fixture.backend.services.storyCodex.updateEntityPerspective({
            projectId: project.id,
            stateId: volatileState.id,
            summary: 'что угодно',
          }),
        ).rejects.toThrow(/Сессионное состояние нельзя править из кодекса/i);
        await expect(
          fixture.backend.services.storyCodex.deleteEntityPerspective({
            projectId: project.id,
            stateId: volatileState.id,
          }),
        ).rejects.toThrow(/Сессионное состояние нельзя править из кодекса/i);
      } finally {
        await fixture.cleanup();
      }
    });

    it('deletes a perspective card by id and it no longer appears in listEntityPerspectives', async () => {
      const fixture = await createBackendFixture();

      try {
        const project = await fixture.backend.repositories.projects.createProject({
          title: 'Тихий двор',
          type: 'interactive-story',
          tags: [],
        });
        await fixture.backend.repositories.sessions.createSession({
          projectId: project.id,
          title: 'Сцена 1',
        });
        const anna = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Алина',
        });
        const kolya = await fixture.backend.services.storyCodex.createEntity({
          projectId: project.id,
          kindId: 'character',
          label: 'Коля',
        });

        const seeded = await fixture.backend.services.storyCodex.authorRelationPerspective({
          projectId: project.id,
          holderEntityId: anna.id,
          targetEntityId: kolya.id,
          summary: 'Опекает младшего брата.',
          band: 2,
        });

        await expect(
          fixture.backend.services.storyCodex.deleteEntityPerspective({
            projectId: project.id,
            stateId: seeded!.id,
          }),
        ).resolves.toEqual({ id: seeded!.id });

        await expect(
          fixture.backend.services.storyCodex.listEntityPerspectives({
            projectId: project.id,
            entityId: kolya.id,
          }),
        ).resolves.toEqual([]);
      } finally {
        await fixture.cleanup();
      }
    });
  });

  it('rejects story entity rows without ref slugs at the database boundary', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'История',
        type: 'interactive-story',
        tags: [],
      });

      await expect(
        fixture.backend.db
          .insertInto('story_entities')
          .values({
            id: 'entity-without-ref-slug',
            project_id: project.id,
            kind_id: 'character',
            label: 'Персонаж без slug',
            summary: '',
            visibility: 'assistant-visible',
            status: 'active',
            attributes_json: {},
            created_at: '2026-05-25T10:00:00.000Z',
            updated_at: '2026-05-25T10:00:00.000Z',
          })
          .execute(),
      ).rejects.toThrow(/ref_slug/i);
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists and updates profile field defaultVisibility (no silent fallback to public)', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryCodexService(fixture.backend.repositories, {
      storyCanonSemanticIndexer: {
        upsertEntity: vi.fn(async () => undefined),
        upsertEvent: vi.fn(async () => undefined),
        deleteEntity: vi.fn(async () => undefined),
        deleteEvent: vi.fn(async () => undefined),
      },
    });

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'История видимости',
        type: 'interactive-story',
        tags: [],
      });

      // Создаём приватное поле (как библиотечный true_personality). Раньше сервис ронял видимость
      // в дефолт 'public', и приватные атрибуты текли всем present.
      const created = await service.createProfileField({
        projectId: project.id,
        kindId: 'character',
        key: 'secret_motive',
        label: 'Тайный мотив',
        defaultVisibility: 'private',
      });

      expect(created.defaultVisibility).toBe('private');

      const afterCreate = await service.listProfileFields({
        projectId: project.id,
        kindId: 'character',
        includeDisabled: true,
      });

      expect(
        afterCreate.find((field) => field.key === 'secret_motive')?.defaultVisibility,
      ).toBe('private');

      // Редактор может менять видимость и обратно — патч тоже должен дойти до БД.
      const updated = await service.updateProfileField({
        projectId: project.id,
        fieldId: created.id,
        defaultVisibility: 'public',
      });

      expect(updated.defaultVisibility).toBe('public');
    } finally {
      await fixture.cleanup();
    }
  });

  it('lists and creates profile field categories (data instead of a hardcoded dictionary)', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryCodexService(fixture.backend.repositories);

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'История категорий',
        type: 'interactive-story',
        tags: [],
      });

      // Проект уже засидирован createProject? Нет — сиды групп сеет ТОЛЬКО projects:createStory
      // (см. backend-services.test.ts). Здесь низкоуровневый createProject без сидов — значит
      // список категорий изначально пуст, и createProfileFieldGroup должен работать на голом
      // проекте (первая категория, sortOrder=1000).
      await expect(
        service.listProfileFieldGroups({ projectId: project.id, kindId: 'character' }),
      ).resolves.toEqual([]);

      const created = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: '  Снаряжение  ',
      });

      expect(created).toMatchObject({
        projectId: project.id,
        kindId: 'character',
        label: 'Снаряжение',
        sortOrder: 1000,
        // Категории, создаваемые пользователем через этот канал, никогда не системные.
        isSystem: false,
      });
      expect(created.key).toMatch(/^[a-z][a-z0-9_]*$/u);

      const secondCreated = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: 'Магия',
      });

      // Инкремент sortOrder относительно максимума существующих групп этого вида.
      expect(secondCreated.sortOrder).toBe(1010);

      await expect(
        service.listProfileFieldGroups({ projectId: project.id, kindId: 'character' }),
      ).resolves.toEqual([
        expect.objectContaining({ key: created.key, label: 'Снаряжение' }),
        expect.objectContaining({ key: secondCreated.key, label: 'Магия' }),
      ]);

      // Другой вид (location) не видит категории character — справочник per-kind.
      await expect(
        service.listProfileFieldGroups({ projectId: project.id, kindId: 'location' }),
      ).resolves.toEqual([]);
      // Без kindId — все виды разом.
      await expect(
        service.listProfileFieldGroups({ projectId: project.id }),
      ).resolves.toHaveLength(2);

      // Идемпотентное создание по лейблу (без учёта регистра/пробелов вокруг): повторное
      // «создание» той же по смыслу категории возвращает существующую, а не плодит дубль.
      const repeatedByLabel = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: 'снаряжение',
      });

      expect(repeatedByLabel.key).toBe(created.key);
      await expect(
        service.listProfileFieldGroups({ projectId: project.id, kindId: 'character' }),
      ).resolves.toHaveLength(2);
    } finally {
      await fixture.cleanup();
    }
  });

  it('renames a custom profile field category but refuses system categories and label duplicates', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryCodexService(fixture.backend.repositories);

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Категории: переименование',
        type: 'interactive-story',
        tags: [],
      });
      const systemGroup = await fixture.backend.repositories.storyProfileFieldGroups.createGroup({
        projectId: project.id,
        kindId: 'character',
        key: 'appearance',
        label: 'Облик',
        sortOrder: 10,
        isSystem: true,
      });
      const customGroup = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: 'Снаряжение',
      });
      const otherCustomGroup = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: 'Магия',
      });

      const renamed = await service.renameProfileFieldGroup({
        projectId: project.id,
        groupId: customGroup.id,
        label: '  Инвентарь  ',
      });

      expect(renamed).toMatchObject({ id: customGroup.id, key: customGroup.key, label: 'Инвентарь' });

      // Системную категорию переименовать нельзя.
      await expect(
        service.renameProfileFieldGroup({
          projectId: project.id,
          groupId: systemGroup.id,
          label: 'Внешность',
        }),
      ).rejects.toThrow('Системную категорию нельзя переименовать.');

      // Дубль label (без учёта регистра) среди категорий того же вида — отказ.
      await expect(
        service.renameProfileFieldGroup({
          projectId: project.id,
          groupId: otherCustomGroup.id,
          label: 'инвентарь',
        }),
      ).rejects.toThrow('Категория с таким названием уже есть.');

      // Несуществующая категория — отдельная ошибка «не найдена».
      await expect(
        service.renameProfileFieldGroup({
          projectId: project.id,
          groupId: 'group-missing',
          label: 'Что угодно',
        }),
      ).rejects.toThrow('Категория не найдена.');
    } finally {
      await fixture.cleanup();
    }
  });

  it('deletes a custom profile field category transactionally, clearing settings.group on its fields', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryCodexService(fixture.backend.repositories);

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Категории: удаление',
        type: 'interactive-story',
        tags: [],
      });
      const systemGroup = await fixture.backend.repositories.storyProfileFieldGroups.createGroup({
        projectId: project.id,
        kindId: 'character',
        key: 'notes',
        label: 'Заметки',
        sortOrder: 40,
        isSystem: true,
      });
      const customGroup = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: 'Снаряжение',
      });

      // Два поля вида ссылаются на удаляемую категорию, одно — на другую (не должно тронуться).
      await fixture.backend.repositories.storyProfileFields.upsertFields({
        projectId: project.id,
        fields: [
          {
            kindId: 'character',
            key: 'weapon',
            label: 'Оружие',
            description: '',
            fieldType: 'tag_list',
            valueFormat: 'compact_tags',
            includeInContext: true,
            isEnabled: true,
            isRequired: false,
            isSystem: false,
            promptHint: '',
            settings: { group: customGroup.key },
            sortOrder: 100,
            storagePath: 'attributes.weapon',
          },
          {
            kindId: 'character',
            key: 'armor',
            label: 'Броня',
            description: '',
            fieldType: 'tag_list',
            valueFormat: 'compact_tags',
            includeInContext: true,
            isEnabled: true,
            isRequired: false,
            isSystem: false,
            promptHint: '',
            settings: { group: customGroup.key },
            sortOrder: 110,
            storagePath: 'attributes.armor',
          },
          {
            kindId: 'character',
            key: 'motto',
            label: 'Девиз',
            description: '',
            fieldType: 'short_text',
            valueFormat: 'free_text',
            includeInContext: true,
            isEnabled: true,
            isRequired: false,
            isSystem: false,
            promptHint: '',
            settings: { group: systemGroup.key },
            sortOrder: 120,
            storagePath: 'attributes.motto',
          },
        ],
      });

      const result = await service.deleteProfileFieldGroup({
        projectId: project.id,
        groupId: customGroup.id,
      });

      expect(result).toEqual({ id: customGroup.id, movedFieldCount: 2 });

      const fieldsAfterDelete = await fixture.backend.repositories.storyProfileFields.listFields({
        projectId: project.id,
        kindId: 'character',
        includeDisabled: true,
      });
      const weapon = fieldsAfterDelete.find((field) => field.key === 'weapon');
      const armor = fieldsAfterDelete.find((field) => field.key === 'armor');
      const motto = fieldsAfterDelete.find((field) => field.key === 'motto');

      expect(weapon?.settings_json).toEqual({});
      expect(armor?.settings_json).toEqual({});
      // Поле, ссылавшееся на другую (не удаляемую) категорию, не тронуто.
      expect(motto?.settings_json).toEqual({ group: systemGroup.key });

      await expect(
        service.listProfileFieldGroups({ projectId: project.id, kindId: 'character' }),
      ).resolves.toEqual([expect.objectContaining({ id: systemGroup.id })]);

      // Системную категорию удалить нельзя.
      await expect(
        service.deleteProfileFieldGroup({ projectId: project.id, groupId: systemGroup.id }),
      ).rejects.toThrow('Системную категорию нельзя удалить.');
    } finally {
      await fixture.cleanup();
    }
  });

  it('reorders profile field categories (including system ones), rejecting an incomplete id set', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryCodexService(fixture.backend.repositories);

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Категории: пересортировка',
        type: 'interactive-story',
        tags: [],
      });
      const first = await fixture.backend.repositories.storyProfileFieldGroups.createGroup({
        projectId: project.id,
        kindId: 'character',
        key: 'appearance',
        label: 'Облик',
        sortOrder: 10,
        isSystem: true,
      });
      const second = await fixture.backend.repositories.storyProfileFieldGroups.createGroup({
        projectId: project.id,
        kindId: 'character',
        key: 'inner',
        label: 'Внутренний мир',
        sortOrder: 20,
        isSystem: true,
      });
      const third = await service.createProfileFieldGroup({
        projectId: project.id,
        kindId: 'character',
        label: 'Снаряжение',
      });

      // Неполный набор id (не хватает third) — отказ, порядок не применяется.
      await expect(
        service.reorderProfileFieldGroups({
          projectId: project.id,
          kindId: 'character',
          orderedGroupIds: [second.id, first.id],
        }),
      ).rejects.toThrow('Порядок должен включать все категории вида.');

      // Новый порядок — системная категория (second) двигается ПЕРЕД другой системной (first), а
      // пользовательская (third) — в начало: пересортировка разрешена всем категориям вида.
      const reordered = await service.reorderProfileFieldGroups({
        projectId: project.id,
        kindId: 'character',
        orderedGroupIds: [third.id, second.id, first.id],
      });

      expect(reordered.map((group) => group.id)).toEqual([third.id, second.id, first.id]);
      expect(reordered.map((group) => group.sortOrder)).toEqual([10, 20, 30]);

      // Список групп читается уже в применённом (новом) порядке.
      await expect(
        service.listProfileFieldGroups({ projectId: project.id, kindId: 'character' }),
      ).resolves.toEqual([
        expect.objectContaining({ id: third.id }),
        expect.objectContaining({ id: second.id }),
        expect.objectContaining({ id: first.id }),
      ]);
    } finally {
      await fixture.cleanup();
    }
  });
});
