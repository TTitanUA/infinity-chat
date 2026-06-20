// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

const timestamp = '2026-05-25T10:00:00.000Z';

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
      const agent = await repos.storyCharacterAgents.upsertConfig({
        projectId: project.id,
        entityId: sister.id,
        config: {
          enabled: true,
          displayName: 'Алина',
          goals: [],
          boundaries: [],
        },
      });
      await repos.storyCharacterAgents.createRun({
        turnRunId: 'turn-run-1',
        projectId: project.id,
        sessionId: session.id,
        agentId: agent.id,
        entityId: sister.id,
        userMessageId: userMessage.id,
        narratorAssistantMessageId: assistantMessage.id,
        status: 'ok',
        sanitizedIntent: {
          entityId: sister.id,
          displayName: 'Алина',
          status: 'ok',
          intent: '',
          line: null,
          feeling: null,
          noticed: null,
          imageIntent: null,
          publicIntent: '',
          speech: null,
          action: null,
          visibleEmotion: null,
          publicConstraints: [],
          psycheSignals: [],
          error: null,
        },
        trace: { source: 'test' },
        error: null,
      });
      await repos.jobs.createJob({
        type: 'story-scene-checkpoint',
        userStatus: 'queued',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        details: { sessionId: session.id },
      });

      const updated = await repos.storySceneReset.resetGeneratedData({
        projectId: project.id,
        sessionId: session.id,
        settings: {
          custom: { keep: true },
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: preparedSceneSetup(false),
          },
        },
      });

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
      await expect(countRows('story_subjective_states', session.id, db)).resolves.toBe(0);
      await expect(countRows('story_subjective_proposals', session.id, db)).resolves.toBe(0);
      await expect(countRows('story_character_agent_runs', session.id, db)).resolves.toBe(0);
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
    | 'story_character_agent_runs'
    | 'story_events'
    | 'story_state_deltas'
    | 'story_state_snapshots'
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
