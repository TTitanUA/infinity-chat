// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { jsonb } from '@main/db/json';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { appendStoryAttributeHistoryInExecutor } from '@main/db/repositories/story-attribute-history';
import { buildStoryEntityRevisionSlice } from '@main/db/repositories/story-entity-revisions';
import { appendStoryRelationHistoryInExecutor } from '@main/db/repositories/story-relation-history';
import { createPostgresTestDb } from './postgres-test-db';

const timestamp = '2026-05-25T10:00:00.000Z';

// Черновые настройки, которые вернул бы buildSettings-колбэк сервиса при успешном reset.
const draftSceneSettings = {
  story: {
    sessionKind: 'scene',
    phase: 'draft',
    preparationRequired: true,
  },
};

describe('story scene reset repository', () => {
  it('clears generated scene data while preserving project-level records', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Лето в деревне',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Поезд',
        settings: {
          custom: { keep: true },
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            readyAt: timestamp,
            completedAt: timestamp,
            sceneSetup: preparedSceneSetup(true),
          },
        },
      });
      const hero = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Артем',
      });
      const sister = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Алина',
      });
      const userMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Я смотрю в окно.',
      });
      const assistantMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Нарратор отвечает.',
      });
      await repos.messageTraces.upsertTrace({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistantMessage.id,
        runId: 'turn-run-1',
        graph: {
          version: 1,
          nodes: [],
          edges: [],
        },
      });
      await repos.summaries.createSummary({
        projectId: project.id,
        sessionId: session.id,
        kind: 'range',
        content: 'Сводка сцены.',
        rangeStartMessageId: userMessage.id,
        rangeEndMessageId: assistantMessage.id,
        metadata: {
          domain: 'story-scene-checkpoint',
          formatVersion: 1,
        },
      });
      const sessionMemory = await repos.memory.createMemoryItem({
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        type: 'session-state',
        content: 'Сессионная память.',
      });
      await repos.memory.addMemoryEvent({
        eventType: 'memory.created',
        projectId: project.id,
        sessionId: session.id,
        memoryItemId: sessionMemory.id,
      });
      await repos.memory.createMemoryCandidate({
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        type: 'session-state',
        content: 'Кандидат сцены.',
        sourceType: 'message',
        sourceMessageId: assistantMessage.id,
      });
      const projectMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'project-state',
        content: 'Проектная память.',
      });
      await repos.memory.addMemoryEvent({
        eventType: 'memory.created',
        projectId: project.id,
        memoryItemId: projectMemory.id,
      });
      await repos.storyCodex.createEvent({
        projectId: project.id,
        sessionId: session.id,
        sceneKey: 'Поезд',
        status: 'draft',
        summary: 'Событие сцены.',
        sourceMessageId: assistantMessage.id,
      });
      const projectEvent = await repos.storyCodex.createEvent({
        projectId: project.id,
        sceneKey: 'Поезд',
        status: 'canon',
        summary: 'Канон проекта.',
      });
      // Канон, повышенный завершением ИМЕННО этой сцены (помечен источником-сессией в attributes),
      // должен откатиться при очистке сцены.
      const sceneCanonEvent = await repos.storyCodex.createEvent({
        projectId: project.id,
        sceneKey: 'Поезд',
        status: 'canon',
        summary: 'Канон этой сцены.',
        attributes: { sourceSessionId: session.id },
      });
      await db
        .insertInto('story_state_snapshots')
        .values([
          {
            id: 'scene-snapshot-0',
            project_id: project.id,
            session_id: session.id,
            source_message_id: null,
            revision: 0,
            state_json: { phase: 'start' },
            created_at: timestamp,
          },
          {
            id: 'scene-snapshot-1',
            project_id: project.id,
            session_id: session.id,
            source_message_id: assistantMessage.id,
            revision: 1,
            state_json: { phase: 'after-turn' },
            created_at: timestamp,
          },
        ])
        .execute();
      await db
        .insertInto('story_state_deltas')
        .values({
          id: 'scene-delta-1',
          project_id: project.id,
          session_id: session.id,
          user_message_id: userMessage.id,
          assistant_message_id: assistantMessage.id,
          base_snapshot_id: 'scene-snapshot-0',
          resulting_snapshot_id: 'scene-snapshot-1',
          delta_json: { beats: ['first-turn'] },
          created_at: timestamp,
        })
        .execute();
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: sister.id,
        targetEntityId: hero.id,
        kind: 'sentiment',
        stateKey: 'default',
        value: subjectiveValue('Алина раздражена Артемом.'),
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
      });
      await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: sister.id,
        targetEntityId: hero.id,
        kind: 'belief',
        stateKey: 'default',
        proposedValue: subjectiveValue('Алина думает, что Артем упрямится.'),
        sourceMessageId: assistantMessage.id,
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
        turnRunId: 'turn-run-1',
      });
      await repos.jobs.createJob({
        type: 'story-scene-checkpoint',
        userStatus: 'queued',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        details: { sessionId: session.id },
      });

      const result = await repos.storySceneReset.resetGeneratedData({
        projectId: project.id,
        sessionId: session.id,
        // Пересборка настроек теперь идёт колбэком ПОД локом (фазовые гейты бросает сервис).
        buildSettings: () => ({
          custom: { keep: true },
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: preparedSceneSetup(false),
          },
        }),
      });
      const updated = result.session;

      // id удалённой сессионной памяти возвращаются для best-effort чистки векторов сервисом.
      expect(result.deletedMemoryItemIds).toEqual([sessionMemory.id]);
      expect(updated.last_message_at).toBeNull();
      expect(updated.settings_json).toMatchObject({
        custom: { keep: true },
        story: {
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: {
            confirmed: false,
            confirmedAt: null,
          },
        },
      });
      await expect(countRows('messages', session.id, db)).resolves.toBe(0);
      await expect(countRows('chat_message_traces', session.id, db)).resolves.toBe(0);
      await expect(countRows('summaries', session.id, db)).resolves.toBe(0);
      await expect(countRows('memory_items', session.id, db)).resolves.toBe(0);
      await expect(countRows('memory_candidates', session.id, db)).resolves.toBe(0);
      await expect(countRows('memory_events', session.id, db)).resolves.toBe(0);
      await expect(countRows('story_events', session.id, db)).resolves.toBe(0);
      await expect(countRows('story_state_snapshots', session.id, db)).resolves.toBe(0);
      await expect(countRows('story_state_deltas', session.id, db)).resolves.toBe(0);
      // Sentiment — project-scope durable-психика; строка без pre-image (записана напрямую, не
      // применением предложения хода) намеренно ПЕРЕЖИВАЕТ reset: сносится только не-project
      // scope (under-delete вместо прежнего over-delete вклада прошлых сцен).
      await expect(countRows('story_subjective_states', session.id, db)).resolves.toBe(1);
      await expect(countRows('story_subjective_proposals', session.id, db)).resolves.toBe(0);
      await expect(countRows('background_jobs', session.id, db)).resolves.toBe(0);
      await expect(repos.memory.getMemoryItem(projectMemory.id)).resolves.toMatchObject({
        id: projectMemory.id,
        session_id: null,
        content: 'Проектная память.',
      });
      const remainingEvents = await repos.storyCodex.listEvents({ projectId: project.id });
      // Не помеченный источником канон проекта остаётся, канон ЭТОЙ сцены откатан.
      expect(remainingEvents).toEqual([
        expect.objectContaining({
          id: projectEvent.id,
          session_id: null,
          summary: 'Канон проекта.',
        }),
      ]);
      expect(remainingEvents.some((event) => event.id === sceneCanonEvent.id)).toBe(false);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  // Scope-aware откат durable-психики: project-scope строка, ОБНОВЛЁННАЯ сценой, восстанавливается
  // pre-image replay'ем в значение «до сцены» (а не удаляется); созданная сценой — удаляется;
  // session-scope — удаляется; project-scope без pre-image — намеренно переживает.
  it('restores project-scope psyche from pre-images and deletes only scene-scoped rows', async () => {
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
      // Прошлая сцена — «последний писатель» durable-строки ДО текущей сцены.
      const previousScene = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Прошлая сцена',
        settings: {
          story: { sessionKind: 'scene', phase: 'completed', preparationRequired: false },
        },
      });
      const scene = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена',
        settings: {
          story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false },
        },
      });
      const hero = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Артем',
      });
      const sister = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Алина',
      });
      const previousMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: previousScene.id,
        role: 'assistant',
        content: 'Прошлая сцена закончилась примирением.',
      });
      const assistantMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: scene.id,
        role: 'assistant',
        content: 'Ссора вспыхивает заново.',
      });

      // Durable-сантимент, накопленный прошлой сценой, — значение «до сцены».
      const before = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: previousScene.id,
        holderEntityId: sister.id,
        targetEntityId: hero.id,
        kind: 'sentiment',
        stateKey: 'default',
        value: subjectiveValue('Алина спокойна и благодарна Артему.'),
        sourceMessageId: previousMessage.id,
        source: 'extractor',
      });

      // Pre-image в момент «Применить» предложения текущей сцены: снапшот прежней строки
      // (та же форма, что пишет captureStorySubjectivePreimage).
      await db
        .insertInto('story_subjective_preimages')
        .values({
          id: 'preimage-updated-1',
          project_id: project.id,
          session_id: scene.id,
          assistant_message_id: assistantMessage.id,
          holder_entity_id: sister.id,
          target_entity_id: hero.id,
          kind: 'sentiment',
          state_key: 'default',
          previous_state_json: jsonb({
            id: before.id,
            session_id: before.session_id,
            scope: before.scope,
            value_json: before.value_json,
            confidence: before.confidence,
            evidence_json: before.evidence_json,
            source_message_id: before.source_message_id,
            source: before.source,
            created_at: before.created_at,
            updated_at: before.updated_at,
          }),
          created_at: timestamp,
        })
        .execute();

      // Сцена перезаписала durable-строку: upsert-in-place рефрешит session_id на текущую сцену и
      // source_message_id на её ассистентское сообщение.
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: scene.id,
        holderEntityId: sister.id,
        targetEntityId: hero.id,
        kind: 'sentiment',
        stateKey: 'default',
        value: subjectiveValue('Алина в ярости на Артема.'),
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
      });

      // Durable-belief, СОЗДАННЫЙ сценой: pre-image «состояния не было» (NULL) → откат = удалить.
      await db
        .insertInto('story_subjective_preimages')
        .values({
          id: 'preimage-created-1',
          project_id: project.id,
          session_id: scene.id,
          assistant_message_id: assistantMessage.id,
          holder_entity_id: sister.id,
          target_entity_id: hero.id,
          kind: 'belief',
          state_key: 'default',
          previous_state_json: null,
          created_at: timestamp,
        })
        .execute();
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: scene.id,
        holderEntityId: sister.id,
        targetEntityId: hero.id,
        kind: 'belief',
        stateKey: 'default',
        value: subjectiveValue('Алина уверена: Артем прячет письмо.'),
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
      });

      // Волатильная session-scope мысль сцены — сносится scope-aware делитом.
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: scene.id,
        holderEntityId: sister.id,
        kind: 'currentThought',
        stateKey: 'default',
        value: subjectiveValue('Сейчас Алина думает о письме.'),
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
      });

      // Project-scope строка с session_id сцены, но БЕЗ pre-image (GM-reveal/легаси) — намеренно
      // переживает reset (under-delete вместо прежнего over-delete вклада прошлых сцен).
      const survivorSource = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: scene.id,
        holderEntityId: sister.id,
        targetEntityId: hero.id,
        kind: 'desiredImage',
        stateKey: 'default',
        value: subjectiveValue('Алина хочет казаться Артему взрослой.'),
        sourceMessageId: assistantMessage.id,
        source: 'manual',
      });

      const result = await repos.storySceneReset.resetGeneratedData({
        projectId: project.id,
        sessionId: scene.id,
        buildSettings: () => draftSceneSettings,
      });

      const states = await db
        .selectFrom('story_subjective_states')
        .selectAll()
        .where('project_id', '=', project.id)
        .execute();
      const sentiment = states.find((row) => row.kind === 'sentiment');

      // Обновлённая сценой durable-строка ВОССТАНОВЛЕНА «как до сцены» (id/провенанс прежние),
      // а не удалена.
      expect(sentiment).toMatchObject({
        id: before.id,
        session_id: previousScene.id,
        scope: 'project',
        source_message_id: previousMessage.id,
      });
      expect(sentiment?.value_json).toMatchObject({
        summary: 'Алина спокойна и благодарна Артему.',
      });
      // Созданная сценой durable-строка удалена по pre-image «не существовало».
      expect(states.some((row) => row.kind === 'belief')).toBe(false);
      // Session-scope строка сцены удалена.
      expect(states.some((row) => row.kind === 'currentThought')).toBe(false);
      // Project-scope строка без pre-image пережила reset со своим значением.
      const survivor = states.find((row) => row.kind === 'desiredImage');
      expect(survivor).toMatchObject({ id: survivorSource.id, session_id: scene.id });
      expect(survivor?.value_json).toMatchObject({
        summary: 'Алина хочет казаться Артему взрослой.',
      });
      // Pre-image журнал сцены снят явным делитом.
      await expect(countRows('story_subjective_preimages', scene.id, db)).resolves.toBe(0);
      expect(result.session.settings_json).toMatchObject({ story: { phase: 'draft' } });

      // Идемпотентность: повторный reset уже очищенной сцены проходит без ошибок и не трогает
      // восстановленные/пережившие строки.
      const second = await repos.storySceneReset.resetGeneratedData({
        projectId: project.id,
        sessionId: scene.id,
        buildSettings: () => draftSceneSettings,
      });

      expect(second.deletedMemoryItemIds).toEqual([]);
      expect(second.revert.removedRevisions).toBe(0);
      await expect(
        db
          .selectFrom('story_subjective_states')
          .select((eb) => eb.fn.countAll<number>().as('count'))
          .where('project_id', '=', project.id)
          .executeTakeFirstOrThrow()
          .then((row) => Number(row.count)),
      ).resolves.toBe(2);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  // Откат durable-вклада ключуется source_session_id, а не scene key (= title): пачка одноимённой
  // чужой сцены не тронута, а ревизии переименованной сцены (source_scene_key ≠ текущий title)
  // всё равно инвертируются. То же для relation/attribute-history.
  it('reverts revisions and history by source_session_id, leaving a same-named scene untouched', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Лето в деревне',
        type: 'interactive-story',
        tags: [],
      });
      // Сцена A после записи ревизий была «переименована»: её title больше не равен ключу «Сцена».
      const sceneA = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена (переименована)',
        settings: {
          story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false },
        },
      });
      // Сцена B носит то самое имя «Сцена» — легаси-откат по scene key задел бы её вклад.
      const sceneB = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена',
        settings: {
          story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false },
        },
      });
      const brother = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Артем',
        summary: 'Хмурый брат.',
      });
      const sister = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Алина',
        summary: 'Ироничная сестра.',
      });

      // Durable-вклад сцены A: правка сущности + ревизия под общим ключом «Сцена».
      const brotherBefore = buildStoryEntityRevisionSlice(brother);
      const brotherAfter = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: brother.id,
        label: 'Артем (после сцены A)',
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: sceneA.id,
        sourceSceneKey: 'Сцена',
        targetKind: 'entity',
        targetId: brother.id,
        op: 'update',
        before: brotherBefore,
        after: buildStoryEntityRevisionSlice(brotherAfter),
      });

      // Durable-вклад одноимённой сцены B — не должен быть задет откатом A.
      const sisterBefore = buildStoryEntityRevisionSlice(sister);
      const sisterAfter = await repos.storyCodex.updateEntity({
        projectId: project.id,
        id: sister.id,
        label: 'Алина (после сцены B)',
      });
      await repos.storyEntityRevisions.recordRevision({
        projectId: project.id,
        sourceSessionId: sceneB.id,
        sourceSceneKey: 'Сцена',
        targetKind: 'entity',
        targetId: sister.id,
        op: 'update',
        before: sisterBefore,
        after: buildStoryEntityRevisionSlice(sisterAfter),
      });

      // История связи и атрибутов: по строке от каждой сцены под одним ключом «Сцена».
      const relation = await repos.storyCodex.createRelation({
        projectId: project.id,
        sourceEntityId: brother.id,
        targetEntityId: sister.id,
        relationType: 'брат-сестра',
      });
      await appendStoryRelationHistoryInExecutor(db, {
        projectId: project.id,
        relationId: relation.id,
        storyTimeOrdinal: 1,
        sourceSessionId: sceneA.id,
        sourceSceneKey: 'Сцена',
        op: 'update',
        relationType: 'брат-сестра',
        reachJson: { all: true, holders: [] },
        summary: 'Изменение из сцены A.',
      });
      await appendStoryRelationHistoryInExecutor(db, {
        projectId: project.id,
        relationId: relation.id,
        storyTimeOrdinal: 2,
        sourceSessionId: sceneB.id,
        sourceSceneKey: 'Сцена',
        op: 'update',
        relationType: 'брат-сестра',
        reachJson: { all: true, holders: [] },
        summary: 'Изменение из сцены B.',
      });
      await appendStoryAttributeHistoryInExecutor(db, {
        projectId: project.id,
        entityId: brother.id,
        attributeKey: 'настроение',
        storyTimeOrdinal: 1,
        sourceSessionId: sceneA.id,
        sourceSceneKey: 'Сцена',
        op: 'update',
        value: 'мрачное',
        visibility: 'public',
        note: null,
      });
      await appendStoryAttributeHistoryInExecutor(db, {
        projectId: project.id,
        entityId: sister.id,
        attributeKey: 'настроение',
        storyTimeOrdinal: 2,
        sourceSessionId: sceneB.id,
        sourceSceneKey: 'Сцена',
        op: 'update',
        value: 'весёлое',
        visibility: 'public',
        note: null,
      });

      const result = await repos.storySceneReset.resetGeneratedData({
        projectId: project.id,
        sessionId: sceneA.id,
        buildSettings: () => draftSceneSettings,
      });

      // Инвертирована и снята только пачка сцены A (переименование ей не помешало).
      expect(result.revert).toMatchObject({
        removedRevisions: 1,
        restoredTargets: 1,
        skippedDiverged: 0,
      });

      const entities = await repos.storyCodex.listEntities({ projectId: project.id });

      expect(entities.find((entity) => entity.id === brother.id)?.label).toBe('Артем');
      expect(entities.find((entity) => entity.id === sister.id)?.label).toBe(
        'Алина (после сцены B)',
      );

      const revisions = await db
        .selectFrom('story_entity_revisions')
        .selectAll()
        .where('project_id', '=', project.id)
        .execute();

      expect(revisions).toHaveLength(1);
      expect(revisions[0]).toMatchObject({ source_session_id: sceneB.id });

      const relationHistory = await db
        .selectFrom('story_relation_history')
        .selectAll()
        .where('project_id', '=', project.id)
        .execute();

      expect(relationHistory).toHaveLength(1);
      expect(relationHistory[0]).toMatchObject({
        source_session_id: sceneB.id,
        summary: 'Изменение из сцены B.',
      });

      const attributeHistory = await db
        .selectFrom('story_attribute_history')
        .selectAll()
        .where('project_id', '=', project.id)
        .execute();

      expect(attributeHistory).toHaveLength(1);
      expect(attributeHistory[0]).toMatchObject({
        source_session_id: sceneB.id,
        value: 'весёлое',
      });
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('blocks the reset while a scene background job is running and clears queued jobs on success', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Маяк',
        type: 'interactive-story',
        tags: [],
      });
      const scene = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена',
        settings: {
          story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false },
        },
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: scene.id,
        role: 'assistant',
        content: 'Нарратор отвечает.',
      });
      // Running-джоб пишет по уже прочитанным строкам — reset обязан подождать его завершения.
      const runningJob = await repos.jobs.createJob({
        type: 'story-scene-checkpoint',
        userStatus: 'Собираю сводку',
        scopeType: 'session',
        projectId: project.id,
        sessionId: scene.id,
        details: { sessionId: scene.id },
      });
      await repos.jobs.updateJob(runningJob.id, { status: 'running' });
      // Queued-джоб не блокирует — его снимет делит background_jobs.
      await repos.jobs.createJob({
        type: 'story-scene-checkpoint',
        userStatus: 'В очереди',
        scopeType: 'session',
        projectId: project.id,
        sessionId: scene.id,
        details: { sessionId: scene.id },
      });

      await expect(
        repos.storySceneReset.resetGeneratedData({
          projectId: project.id,
          sessionId: scene.id,
          buildSettings: () => draftSceneSettings,
        }),
      ).rejects.toThrow('Дождитесь завершения фоновой задачи сцены.');

      // Гвард сработал ДО делитов — транзакция откатилась целиком.
      await expect(countRows('messages', scene.id, db)).resolves.toBe(1);
      await expect(countRows('background_jobs', scene.id, db)).resolves.toBe(2);

      await repos.jobs.updateJob(runningJob.id, { status: 'succeeded' });

      await repos.storySceneReset.resetGeneratedData({
        projectId: project.id,
        sessionId: scene.id,
        buildSettings: () => draftSceneSettings,
      });

      // Не-running джобы (queued/завершённые) прошли гвард и снялись делитом вместе со сценой.
      await expect(countRows('background_jobs', scene.id, db)).resolves.toBe(0);
      await expect(countRows('messages', scene.id, db)).resolves.toBe(0);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  // Авторитетный гейт ПОД локом (репо-сторона): throw из buildSettings-колбэка (фазовый гейт
  // сервиса по forUpdate-настройкам) откатывает ВСЮ транзакцию — ни один делит не применяется.
  it('aborts the whole transaction when buildSettings throws under the lock', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Поместье',
        type: 'interactive-story',
        tags: [],
      });
      const scene = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Сцена',
        settings: {
          story: { sessionKind: 'scene', phase: 'completed', preparationRequired: false },
        },
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: scene.id,
        role: 'assistant',
        content: 'Нарратор отвечает.',
      });
      await repos.memory.createMemoryItem({
        scopeType: 'session',
        projectId: project.id,
        sessionId: scene.id,
        type: 'session-state',
        content: 'Сессионная память.',
      });

      await expect(
        repos.storySceneReset.resetGeneratedData({
          projectId: project.id,
          sessionId: scene.id,
          buildSettings: () => {
            throw new RangeError(
              'Завершённую сцену нельзя очистить: её итоги уже применены к проекту.',
            );
          },
        }),
      ).rejects.toThrow('Завершённую сцену нельзя очистить');

      await expect(countRows('messages', scene.id, db)).resolves.toBe(1);
      await expect(countRows('memory_items', scene.id, db)).resolves.toBe(1);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});

function preparedSceneSetup(confirmed: boolean) {
  return {
    location: 'Поезд',
    participants: ['Артем', 'Алина'],
    playerRole: {
      mode: 'character',
      entityId: null,
      label: 'Артем',
    },
    openingSituation: 'Душное купе поезда.',
    expectedLength: '6 ходов',
    references: {
      fileIds: [],
      memoryItemIds: [],
      storyEntityIds: [],
      storyEventIds: [],
    },
    confirmed,
    confirmedAt: confirmed ? timestamp : null,
  };
}

function subjectiveValue(summary: string) {
  return {
    summary,
    evidence: ['Тестовая реплика.'],
    confidence: 0.8,
    polarity: -0.2,
    band: null,
    details: {},
  };
}

function countRows(
  table:
    | 'background_jobs'
    | 'chat_message_traces'
    | 'memory_candidates'
    | 'memory_events'
    | 'memory_items'
    | 'messages'
    | 'story_events'
    | 'story_state_deltas'
    | 'story_state_snapshots'
    | 'story_subjective_preimages'
    | 'story_subjective_proposals'
    | 'story_subjective_states'
    | 'summaries',
  sessionId: string,
  db: ReturnType<typeof createPostgresKysely>,
) {
  return db
    .selectFrom(table)
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('session_id', '=', sessionId)
    .executeTakeFirstOrThrow()
    .then((row) => Number(row.count));
}
