// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

const timestamp = '2026-05-25T10:00:00.000Z';

describe('story completion repository', () => {
  it('atomically applies a pending completion review once', async () => {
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
      const pendingReview = completionReviewPacket(project.id, 'scene-1', 'pending');
      const appliedReview = {
        ...pendingReview,
        status: 'applied',
        appliedAt: timestamp,
        applied: {
          memoryItemIds: ['memory-promoted-1'],
          storyEventIds: ['event-promoted-1'],
        },
      };
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      const result = await repos.storyCompletion.applyCompletionReview({
        projectId: project.id,
        sessionId: session.id,
        reviewId: pendingReview.id,
        expectedReviewUpdatedAt: pendingReview.updatedAt,
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: appliedReview,
          },
        },
        memoryPromotions: [
          {
            id: 'memory-promoted-1',
            type: 'project-state',
            content: 'Анна доверяет герою записку.',
            priority: 2,
            pinned: true,
            confidence: 0.9,
            metadata: { sourceReviewId: pendingReview.id },
            // Fix 8-reach: держатель знания приходит write-side → должен персиститься в reach_json.
            reach: { all: false, holders: ['npc-anna'] },
          },
        ],
        storyEvents: [
          {
            id: 'event-promoted-1',
            summary: 'Анна передала герою записку.',
            sceneKey: 'Завтрак',
            storyTime: 'утро',
            attributes: { sourceReviewId: pendingReview.id },
            // 0049: охват знания события приходит write-side → должен персиститься в reach_json.
            reach: { all: false, holders: ['npc-anna'] },
          },
        ],
      });

      await expect(
        repos.storyCompletion.applyCompletionReview({
          projectId: project.id,
          sessionId: session.id,
          reviewId: pendingReview.id,
          expectedReviewUpdatedAt: pendingReview.updatedAt,
          settings: result.session.settings_json,
          memoryPromotions: [
            {
              id: 'memory-promoted-2',
              type: 'project-state',
              content: 'Дубликат не должен появиться.',
              priority: 1,
              pinned: false,
              metadata: {},
            },
          ],
          storyEvents: [
            {
              id: 'event-promoted-2',
              summary: 'Дубликат канона не должен появиться.',
              attributes: {},
            },
          ],
        }),
      ).rejects.toThrow('уже применен');

      await expect(repos.memory.listProjectMemory({ projectId: project.id })).resolves.toEqual([
        expect.objectContaining({
          id: 'memory-promoted-1',
          scope_type: 'project',
          session_id: null,
          content: 'Анна доверяет герою записку.',
          // Fix 8-reach: узкий reach доехал write-side (не дефолт-мир) → приватное не течёт всем.
          reach_json: { all: false, holders: ['npc-anna'] },
        }),
      ]);
      await expect(repos.storyCodex.listEvents({ projectId: project.id })).resolves.toEqual([
        expect.objectContaining({
          id: 'event-promoted-1',
          session_id: null,
          status: 'canon',
          summary: 'Анна передала герою записку.',
          // Канон-событие помечается источником-сессией для отката при очистке сцены.
          attributes_json: expect.objectContaining({ sourceSessionId: session.id }),
          // 0049: узкий охват доехал write-side (не дефолт-мир) → событие сцены не знают все НПС.
          reach_json: { all: false, holders: ['npc-anna'] },
        }),
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('advances the project story-time clock once per completed scene', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Хроника',
        type: 'interactive-story',
        tags: [],
      });

      const readClock = async (): Promise<number> =>
        (
          await db
            .selectFrom('projects')
            .select('story_time_clock')
            .where('id', '=', project.id)
            .executeTakeFirstOrThrow()
        ).story_time_clock;
      const readOrdinal = async (sessionId: string): Promise<number | null> =>
        (
          await db
            .selectFrom('sessions')
            .select('story_time_ordinal')
            .where('id', '=', sessionId)
            .executeTakeFirstOrThrow()
        ).story_time_ordinal;

      const completeScene = async (title: string, eventId: string): Promise<string> => {
        const pendingReview = completionReviewPacket(project.id, eventId, 'pending');
        const session = await repos.sessions.createSession({
          projectId: project.id,
          title,
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              completedAt: timestamp,
              completionReview: pendingReview,
            },
          },
        });
        await repos.storyCompletion.applyCompletionReview({
          projectId: project.id,
          sessionId: session.id,
          reviewId: pendingReview.id,
          expectedReviewUpdatedAt: pendingReview.updatedAt,
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              completedAt: timestamp,
              completionReview: { ...pendingReview, status: 'applied', appliedAt: timestamp },
            },
          },
          memoryPromotions: [],
          storyEvents: [{ id: eventId, summary: `Событие ${title}.`, attributes: {} }],
        });

        return session.id;
      };

      expect(await readClock()).toBe(0);

      const firstSessionId = await completeScene('Сцена один', 'event-1');
      expect(await readClock()).toBe(1);
      expect(await readOrdinal(firstSessionId)).toBe(1);

      const secondSessionId = await completeScene('Сцена два', 'event-2');
      expect(await readClock()).toBe(2);
      expect(await readOrdinal(secondSessionId)).toBe(2);

      const events = await repos.storyCodex.listEvents({ projectId: project.id });
      expect(events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'event-1', story_time_ordinal: 1 }),
          expect.objectContaining({ id: 'event-2', story_time_ordinal: 2 }),
        ]),
      );
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('writes relation history stamped with the story-time ordinal and clears it on scene revert', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Родословная',
        type: 'interactive-story',
        tags: [],
      });
      const father = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Отец',
      });
      const son = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Сын',
      });
      const relation = await repos.storyCodex.createRelation({
        projectId: project.id,
        sourceEntityId: son.id,
        targetEntityId: father.id,
        relationType: 'не знает родства',
        reachJson: { all: true, holders: [] },
      });

      const pendingReview = completionReviewPacket(project.id, 'scene-родства', 'pending');
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Откровение',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      await repos.storyCompletion.applyCompletionReview({
        projectId: project.id,
        sessionId: session.id,
        reviewId: pendingReview.id,
        expectedReviewUpdatedAt: pendingReview.updatedAt,
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: { ...pendingReview, status: 'applied', appliedAt: timestamp },
          },
        },
        memoryPromotions: [],
        storyEvents: [],
        relationHistory: [
          {
            relationId: relation.id,
            sourceSessionId: session.id,
            sourceSceneKey: session.title,
            op: 'update',
            relationType: 'отец',
            reachJson: { all: false, holders: [son.id] },
            summary: 'Отец — родитель Сына (секрет, знает только Сын).',
          },
        ],
      });

      const history = await repos.storyRelationHistory.listRelationHistory({
        projectId: project.id,
        relationId: relation.id,
      });

      expect(history).toEqual([
        expect.objectContaining({
          relation_id: relation.id,
          // Сцена продвинула хребет с 0 на 1 — её правка связи штампуется этим ординалом.
          story_time_ordinal: 1,
          source_session_id: session.id,
          source_scene_key: 'Откровение',
          op: 'update',
          relation_type: 'отец',
          reach_json: { all: false, holders: [son.id] },
          summary: 'Отец — родитель Сына (секрет, знает только Сын).',
        }),
      ]);

      // Откат сцены инвертирует её durable-вклад — историю правок связей этой сцены тоже снимаем.
      await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });

      await expect(
        repos.storyRelationHistory.listRelationHistory({
          projectId: project.id,
          relationId: relation.id,
        }),
      ).resolves.toEqual([]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('writes attribute history stamped with the story-time ordinal and clears it on scene revert', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Тихая Гавань',
        type: 'interactive-story',
        tags: [],
      });
      const anna = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Анна',
      });

      const pendingReview = completionReviewPacket(project.id, 'scene-тревоги', 'pending');
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Тревога',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      await repos.storyCompletion.applyCompletionReview({
        projectId: project.id,
        sessionId: session.id,
        reviewId: pendingReview.id,
        expectedReviewUpdatedAt: pendingReview.updatedAt,
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: { ...pendingReview, status: 'applied', appliedAt: timestamp },
          },
        },
        memoryPromotions: [],
        storyEvents: [],
        attributeHistory: [
          {
            entityId: anna.id,
            attributeKey: 'mood',
            sourceSessionId: session.id,
            sourceSceneKey: session.title,
            op: 'create',
            value: 'встревоженная',
            visibility: 'public',
            note: null,
          },
        ],
      });

      const history = await repos.storyAttributeHistory.listAttributeHistory({
        projectId: project.id,
        entityId: anna.id,
      });

      expect(history).toEqual([
        expect.objectContaining({
          entity_id: anna.id,
          attribute_key: 'mood',
          // Сцена продвинула хребет с 0 на 1 — её правка атрибута штампуется этим ординалом.
          story_time_ordinal: 1,
          source_session_id: session.id,
          source_scene_key: 'Тревога',
          op: 'create',
          value: 'встревоженная',
          visibility: 'public',
          note: null,
        }),
      ]);

      // Откат сцены инвертирует её durable-вклад — историю правок атрибутов этой сцены тоже снимаем.
      await repos.storyEntityRevisions.revertScene({
        projectId: project.id,
        sourceSessionId: session.id,
      });

      await expect(
        repos.storyAttributeHistory.listAttributeHistory({
          projectId: project.id,
          entityId: anna.id,
        }),
      ).resolves.toEqual([]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('persists reflection memory and softly supersedes selected old memory', async () => {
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
      const pendingReview = completionReviewPacket(project.id, 'scene-1', 'pending');
      const oldMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'project-state',
        content: 'Алина планирует читать в саду.',
        metadata: { subject: { label: 'Алина' }, source: 'manual' },
      });
      const appliedReview = {
        ...pendingReview,
        status: 'applied',
        appliedAt: timestamp,
        memoryReflections: [
          {
            id: 'reflection-1',
            subject: {
              kind: 'character',
              entityId: 'character-alina',
              label: 'Алина',
              refSlug: 'CH_ALINA_1',
            },
            topic: 'планы',
            relation: 'evolution',
            action: 'merge',
            existingMemory: [
              {
                id: oldMemory.id,
                content: oldMemory.content,
                type: oldMemory.type,
                subject: {
                  kind: 'character',
                  entityId: 'character-alina',
                  label: 'Алина',
                  refSlug: 'CH_ALINA_1',
                },
                selectedForSupersede: true,
              },
            ],
            candidatePromotionIds: ['promotion-1'],
            result: {
              content: 'Алина изначально хотела читать в саду, но теперь готова к реке и лесу.',
              type: 'project-state',
              priority: 3,
              pinned: true,
              confidence: 0.88,
            },
            decision: 'approved',
            appliedMemoryItemId: 'memory-reflection-created',
            supersededMemoryItemIds: [oldMemory.id],
          },
        ],
        applied: {
          memoryItemIds: ['memory-reflection-created'],
          storyEventIds: [],
        },
      };
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      const result = await repos.storyCompletion.applyCompletionReview({
        projectId: project.id,
        sessionId: session.id,
        reviewId: pendingReview.id,
        expectedReviewUpdatedAt: pendingReview.updatedAt,
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: appliedReview,
          },
        },
        memoryPromotions: [],
        memoryReflections: [
          {
            id: 'memory-reflection-created',
            reflectionId: 'reflection-1',
            type: 'project-state',
            content: 'Алина изначально хотела читать в саду, но теперь готова к реке и лесу.',
            priority: 3,
            pinned: true,
            confidence: 0.88,
            subject: {
              kind: 'character',
              entityId: 'character-alina',
              label: 'Алина',
              refSlug: 'CH_ALINA_1',
            },
            candidatePromotionIds: ['promotion-1'],
            relation: 'evolution',
            action: 'merge',
            supersededMemoryItemIds: [oldMemory.id],
          },
        ],
        storyEvents: [],
      });
      const persistedOldMemory = await repos.memory.getMemoryItem(oldMemory.id);
      const visibleMemory = await repos.memory.listProjectMemory({ projectId: project.id });
      const events = await repos.memory.listEvents({ memoryItemId: oldMemory.id });

      expect(result.memoryItems).toEqual([
        expect.objectContaining({
          id: 'memory-reflection-created',
          content: 'Алина изначально хотела читать в саду, но теперь готова к реке и лесу.',
          metadata_json: {
            source: 'story-scene-completion-reflection',
            reviewId: pendingReview.id,
            sourceSessionId: session.id,
            subject: {
              kind: 'character',
              entityId: 'character-alina',
              label: 'Алина',
              refSlug: 'CH_ALINA_1',
            },
            candidatePromotionIds: ['promotion-1'],
            relation: 'evolution',
            action: 'merge',
          },
        }),
      ]);
      expect(persistedOldMemory).toMatchObject({
        id: oldMemory.id,
        status: 'active',
        metadata_json: expect.objectContaining({
          subject: { label: 'Алина' },
          source: 'manual',
          superseded: true,
          supersededByMemoryItemId: 'memory-reflection-created',
          supersededByReviewId: pendingReview.id,
          supersededInSessionId: session.id,
          supersededReason: 'story-scene-completion-reflection:merge',
          supersededInto:
            'Алина изначально хотела читать в саду, но теперь готова к реке и лесу.',
        }),
      });
      expect(visibleMemory.map((row) => row.id)).toContain('memory-reflection-created');
      expect(visibleMemory.map((row) => row.id)).not.toContain(oldMemory.id);
      expect(events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            event_type: 'memory.superseded',
            payload_json: expect.objectContaining({
              memoryItemId: oldMemory.id,
              supersededByMemoryItemId: 'memory-reflection-created',
              reviewId: pendingReview.id,
            }),
          }),
        ]),
      );
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rolls back reflection persistence when supersession ids are outside the project', async () => {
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
      const otherProject = await repos.projects.createProject({
        title: 'Чужой двор',
        type: 'interactive-story',
        tags: [],
      });
      const pendingReview = completionReviewPacket(project.id, 'scene-1', 'pending');
      const foreignMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: otherProject.id,
        type: 'project-state',
        content: 'Чужая память не должна supersede.',
      });
      const appliedReview = {
        ...pendingReview,
        status: 'applied',
        appliedAt: timestamp,
        memoryReflections: [
          {
            id: 'reflection-1',
            subject: {
              kind: 'character',
              entityId: 'character-alina',
              label: 'Алина',
              refSlug: 'CH_ALINA_1',
            },
            topic: 'планы',
            relation: 'evolution',
            action: 'merge',
            existingMemory: [],
            candidatePromotionIds: ['promotion-1'],
            result: {
              content: 'Алина готова к реке и лесу.',
              type: 'project-state',
              priority: 3,
              pinned: true,
              confidence: 0.88,
            },
            decision: 'approved',
            appliedMemoryItemId: 'memory-reflection-created',
            supersededMemoryItemIds: [foreignMemory.id],
          },
        ],
        applied: {
          memoryItemIds: ['memory-reflection-created'],
          storyEventIds: [],
        },
      };
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      await expect(
        repos.storyCompletion.applyCompletionReview({
          projectId: project.id,
          sessionId: session.id,
          reviewId: pendingReview.id,
          expectedReviewUpdatedAt: pendingReview.updatedAt,
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              completedAt: timestamp,
              completionReview: appliedReview,
            },
          },
          memoryPromotions: [],
          memoryReflections: [
            {
              id: 'memory-reflection-created',
              reflectionId: 'reflection-1',
              type: 'project-state',
              content: 'Алина готова к реке и лесу.',
              priority: 3,
              pinned: true,
              confidence: 0.88,
              subject: {
                kind: 'character',
                entityId: 'character-alina',
                label: 'Алина',
                refSlug: 'CH_ALINA_1',
              },
              candidatePromotionIds: ['promotion-1'],
              relation: 'evolution',
              action: 'merge',
              supersededMemoryItemIds: [foreignMemory.id],
            },
          ],
          storyEvents: [],
        }),
      ).rejects.toThrow('Memory item cannot be superseded outside replacement scope');

      await expect(repos.memory.getMemoryItem('memory-reflection-created')).resolves.toBeNull();
      await expect(repos.memory.getMemoryItem(foreignMemory.id)).resolves.toMatchObject({
        id: foreignMemory.id,
        status: 'active',
        metadata_json: {},
      });
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects stale completion review persistence before writing artifacts', async () => {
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
      const pendingReview = completionReviewPacket(project.id, 'scene-1', 'pending');
      const appliedReview = {
        ...pendingReview,
        status: 'applied',
        appliedAt: timestamp,
        applied: {
          memoryItemIds: ['memory-promoted-stale'],
          storyEventIds: [],
        },
      };
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      await expect(
        repos.storyCompletion.applyCompletionReview({
          projectId: project.id,
          sessionId: session.id,
          reviewId: pendingReview.id,
          expectedReviewUpdatedAt: '2026-05-25T09:00:00.000Z',
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              completedAt: timestamp,
              completionReview: appliedReview,
            },
          },
          memoryPromotions: [
            {
              id: 'memory-promoted-stale',
              type: 'project-state',
              content: 'Старый план не должен записаться.',
              priority: 1,
              pinned: false,
              metadata: {},
            },
          ],
          storyEvents: [],
        }),
      ).rejects.toThrow('Пакет завершения сцены изменился.');

      await expect(repos.memory.getMemoryItem('memory-promoted-stale')).resolves.toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('rejects stale review-only completion settings updates', async () => {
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
      const pendingReview = completionReviewPacket(project.id, 'scene-1', 'pending');
      const regeneratedReview = {
        ...pendingReview,
        updatedAt: '2026-05-25T10:01:00.000Z',
        sceneSummary: {
          text: 'Новый итог не должен перетереть свежий пакет.',
          decision: 'approved',
        },
      };
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Завтрак',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: pendingReview,
          },
        },
      });

      await expect(
        repos.storyCompletion.applyCompletionReview({
          projectId: project.id,
          sessionId: session.id,
          reviewId: pendingReview.id,
          expectedReviewUpdatedAt: '2026-05-25T09:59:00.000Z',
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              completedAt: timestamp,
              completionReview: regeneratedReview,
            },
          },
          memoryPromotions: [],
          memoryReflections: [],
          storyEvents: [],
        }),
      ).rejects.toThrow('Пакет завершения сцены изменился.');

      const persistedSession = await repos.sessions.getSession(session.id);

      expect(persistedSession?.settings_json).toMatchObject({
        story: {
          completionReview: {
            updatedAt: pendingReview.updatedAt,
            sceneSummary: {
              text: 'Анна и герой договорились поговорить позже.',
            },
          },
        },
      });
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});

function completionReviewPacket(
  projectId: string,
  sessionId: string,
  status: 'pending' | 'applied',
) {
  return {
    version: 1,
    id: 'review-1',
    status,
    projectId,
    sessionId,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: {
      lastMessageId: 'assistant-1',
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Анна и герой договорились поговорить позже.',
      decision: 'approved',
    },
    memoryPromotions: [],
    memoryReflections: [],
    canonEvents: [],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };
}
