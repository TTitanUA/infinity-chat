// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import type { StoryMechanicsStateDelta } from '@shared/story-state';
import type { StoryProjectSettings, StoryScenePreparation } from '@shared/story-settings';
import { createPostgresTestDb } from '../db/postgres-test-db';

describe('story state repository', () => {
  it('creates story state snapshot and delta tables through migrations', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);

      const tables = await db
        .selectFrom('information_schema.tables')
        .select('table_name')
        .where('table_schema', '=', fixture.schemaName)
        .where('table_name', 'in', ['story_state_snapshots', 'story_state_deltas'])
        .orderBy('table_name')
        .execute();

      expect(tables.map((table) => table.table_name)).toEqual([
        'story_state_deltas',
        'story_state_snapshots',
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('creates one revision-0 initial snapshot per session', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      const first = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      const second = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings({
          mechanics: {
            profile: 'light',
            templateId: 'slice-of-life',
            stats: [{ id: 'stress', label: 'Stress', min: 0, max: 5, value: 5 }],
          },
        }),
        sceneSetup: confirmedSceneSetup({ location: 'Different place' }),
      });

      expect(second.id).toBe(first.id);
      expect(first).toMatchObject({
        project_id: project.id,
        session_id: session.id,
        source_message_id: null,
        revision: 0,
        state_json: {
          version: 1,
          stats: [expect.objectContaining({ id: 'energy', value: 1 })],
          scene: expect.objectContaining({ location: 'Kitchen' }),
        },
      });
    } finally {
      await cleanup();
    }
  });

  it('does not return an initial snapshot for a mismatched project and session', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { session } = await createStoryProject(repos);
      const otherProject = await repos.projects.createProject({
        title: 'Other Story',
        type: 'interactive-story',
        tags: ['story'],
      });

      await repos.storyState.getOrCreateInitialSnapshot({
        projectId: session.project_id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      await expect(
        repos.storyState.getOrCreateInitialSnapshot({
          projectId: otherProject.id,
          sessionId: session.id,
          projectSettings: storyProjectSettings(),
          sceneSetup: confirmedSceneSetup(),
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await cleanup();
    }
  });

  it('applies a delta into a delta row and assistant-linked resulting snapshot', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      const userMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Drink coffee.',
      });
      const assistantMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'You take a careful sip.',
      });
      const baseSnapshot = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const result = await repos.storyState.applyDelta({
        projectId: project.id,
        sessionId: session.id,
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 2 }] }),
      });
      const deltas = await repos.storyState.listDeltasForSession(session.id);

      expect(result.baseSnapshot.id).toBe(baseSnapshot.id);
      expect(result.snapshot).toMatchObject({
        project_id: project.id,
        session_id: session.id,
        source_message_id: assistantMessage.id,
        revision: 1,
        state_json: {
          version: 1,
          stats: [expect.objectContaining({ id: 'energy', value: 3 })],
        },
      });
      expect(result.delta).toMatchObject({
        project_id: project.id,
        session_id: session.id,
        user_message_id: userMessage.id,
        assistant_message_id: assistantMessage.id,
        base_snapshot_id: baseSnapshot.id,
        resulting_snapshot_id: result.snapshot.id,
      });
      expect(deltas).toHaveLength(1);
      expect(deltas[0]?.id).toBe(result.delta.id);
    } finally {
      await cleanup();
    }
  });

  it('applies an out-of-band GM edit as a new snapshot revision without a delta row', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      const base = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const result = await repos.storyState.applyGmStateEdit({
        projectId: project.id,
        sessionId: session.id,
        delta: storyDelta({
          scene: { conditionDeltas: [{ entityId: 'hero', op: 'add', tag: 'ранен', since: 0 }] },
        }),
      });

      expect(result.baseSnapshot.id).toBe(base.id);
      expect(result.snapshot).toMatchObject({
        revision: 1,
        source_message_id: null,
        state_json: {
          scene: expect.objectContaining({
            conditions: { hero: [expect.objectContaining({ tag: 'ранен' })] },
          }),
        },
      });
      // GM edits are snapshot-only revisions (delta rows are NOT NULL message-linked turn provenance).
      expect(await repos.storyState.listDeltasForSession(session.id)).toEqual([]);
      expect((await repos.storyState.getCurrentSnapshot({ sessionId: session.id }))?.id).toBe(
        result.snapshot.id,
      );
    } finally {
      await cleanup();
    }
  });

  it('rejects a GM edit when no snapshot exists yet', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);

      await expect(
        repos.storyState.applyGmStateEdit({
          projectId: project.id,
          sessionId: session.id,
          delta: storyDelta(),
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await cleanup();
    }
  });

  it('rejects direct DB inserts with story state references outside the owning session scope', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const first = await createStoryProject(repos);
      const second = await createStoryProject(repos);
      await repos.messages.appendMessage({
        projectId: first.project.id,
        sessionId: first.session.id,
        role: 'user',
        content: 'First user.',
      });
      const firstAssistant = await repos.messages.appendMessage({
        projectId: first.project.id,
        sessionId: first.session.id,
        role: 'assistant',
        content: 'First assistant.',
      });
      const secondUser = await repos.messages.appendMessage({
        projectId: second.project.id,
        sessionId: second.session.id,
        role: 'user',
        content: 'Second user.',
      });
      const secondAssistant = await repos.messages.appendMessage({
        projectId: second.project.id,
        sessionId: second.session.id,
        role: 'assistant',
        content: 'Second assistant.',
      });
      const secondUnusedAssistant = await repos.messages.appendMessage({
        projectId: second.project.id,
        sessionId: second.session.id,
        role: 'assistant',
        content: 'Second assistant not linked to state.',
      });
      const firstBase = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: first.project.id,
        sessionId: first.session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      const secondBase = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: second.project.id,
        sessionId: second.session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      const secondResult = await repos.storyState.applyDelta({
        projectId: second.project.id,
        sessionId: second.session.id,
        userMessageId: secondUser.id,
        assistantMessageId: secondAssistant.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 1 }] }),
      });

      await expect(
        connection.db
          .insertInto('story_state_snapshots')
          .values({
            id: 'snapshot-wrong-message-scope',
            project_id: first.project.id,
            session_id: first.session.id,
            source_message_id: secondUnusedAssistant.id,
            revision: 1,
            state_json: firstBase.state_json,
          })
          .executeTakeFirstOrThrow(),
      ).rejects.toThrow(/story_state_snapshots\.source_message_id project mismatch/i);

      await expect(
        connection.db
          .insertInto('story_state_deltas')
          .values({
            id: 'delta-wrong-reference-scope',
            project_id: first.project.id,
            session_id: first.session.id,
            user_message_id: secondUser.id,
            assistant_message_id: firstAssistant.id,
            base_snapshot_id: secondBase.id,
            resulting_snapshot_id: secondResult.snapshot.id,
            delta_json: storyDelta(),
          })
          .executeTakeFirstOrThrow(),
      ).rejects.toThrow(/story_state_deltas\..*project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects an explicit stale base snapshot before inserting a duplicate revision', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      const initial = await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      const firstUser = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Drink coffee.',
      });
      const firstAssistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Coffee helps.',
      });
      await repos.storyState.applyDelta({
        projectId: project.id,
        sessionId: session.id,
        userMessageId: firstUser.id,
        assistantMessageId: firstAssistant.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 1 }] }),
      });
      const secondUser = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Keep going.',
      });
      const secondAssistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'The day moves on.',
      });

      await expect(
        repos.storyState.applyDelta({
          projectId: project.id,
          sessionId: session.id,
          userMessageId: secondUser.id,
          assistantMessageId: secondAssistant.id,
          baseSnapshotId: initial.id,
          delta: storyDelta({ stats: [{ id: 'energy', delta: 1 }] }),
        }),
      ).rejects.toThrow(/current story state snapshot/i);
    } finally {
      await cleanup();
    }
  });

  it('uses message foreign key cascades to restore current state after branch deletion', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      const firstUser = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Drink coffee.',
      });
      const firstAssistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Coffee helps.',
      });
      await repos.storyState.applyDelta({
        projectId: project.id,
        sessionId: session.id,
        userMessageId: firstUser.id,
        assistantMessageId: firstAssistant.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 2 }] }),
      });
      const secondUser = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Rush outside.',
      });
      const secondAssistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'The hurry catches up with you.',
      });
      await repos.storyState.applyDelta({
        projectId: project.id,
        sessionId: session.id,
        userMessageId: secondUser.id,
        assistantMessageId: secondAssistant.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: -1 }] }),
      });

      expect((await repos.storyState.getCurrentSnapshot({ sessionId: session.id }))?.revision).toBe(
        2,
      );

      await repos.messages.deleteMessagesAfter({
        sessionId: session.id,
        messageId: firstUser.id,
      });

      const currentAfterDelete = await repos.storyState.getCurrentSnapshot({
        sessionId: session.id,
      });
      const remainingDeltas = await repos.storyState.listDeltasForSession(session.id);

      expect(currentAfterDelete).toMatchObject({
        revision: 0,
        source_message_id: null,
        state_json: {
          stats: [expect.objectContaining({ id: 'energy', value: 1 })],
        },
      });
      expect(remainingDeltas).toEqual([]);

      const replacementAssistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'A quieter branch begins.',
      });
      const replacement = await repos.storyState.applyDelta({
        projectId: project.id,
        sessionId: session.id,
        userMessageId: firstUser.id,
        assistantMessageId: replacementAssistant.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: -2 }] }),
      });

      expect(replacement.snapshot).toMatchObject({
        revision: 1,
        state_json: {
          stats: [expect.objectContaining({ id: 'energy', value: -1 })],
        },
      });
    } finally {
      await cleanup();
    }
  });

  it('truncateForDiscardedMessages removes GM revisions layered on top of the discarded turn', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      const user = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Drink coffee.',
      });
      const assistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Coffee helps.',
      });
      await repos.storyState.applyDelta({
        projectId: project.id,
        sessionId: session.id,
        userMessageId: user.id,
        assistantMessageId: assistant.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 2 }] }),
      });
      // Пультовая правка ПОВЕРХ хода: ревизия без source_message_id — FK-каскад удаления
      // сообщений её не снимет, и без явного усечения состояние «застывало» мутированным.
      await repos.storyState.applyGmStateEdit({
        projectId: project.id,
        sessionId: session.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 5 }] }),
      });

      expect((await repos.storyState.getCurrentSnapshot({ sessionId: session.id }))?.revision).toBe(
        2,
      );

      const result = await repos.storyState.truncateForDiscardedMessages({
        projectId: project.id,
        sessionId: session.id,
        discardedAssistantMessageIds: [assistant.id],
      });

      expect(result).toEqual({ baseRevision: 0, deletedSnapshots: 2 });

      const current = await repos.storyState.getCurrentSnapshot({ sessionId: session.id });

      expect(current).toMatchObject({
        revision: 0,
        source_message_id: null,
        state_json: {
          stats: [expect.objectContaining({ id: 'energy', value: 1 })],
        },
      });
      expect(await repos.storyState.listDeltasForSession(session.id)).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('truncateForDiscardedMessages is a no-op when the branch wrote no state', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const result = await repos.storyState.truncateForDiscardedMessages({
        projectId: project.id,
        sessionId: session.id,
        discardedAssistantMessageIds: ['missing-assistant'],
      });

      expect(result).toBeNull();
      expect((await repos.storyState.getCurrentSnapshot({ sessionId: session.id }))?.revision).toBe(
        0,
      );
    } finally {
      await cleanup();
    }
  });

  it('truncateForDiscardedMessages catches a GM revision layered on a snapshot-less discarded turn (chronological anchor)', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session } = await createStoryProject(repos);
      await repos.storyState.getOrCreateInitialSnapshot({
        projectId: project.id,
        sessionId: session.id,
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Drink coffee.',
      });
      // Ход снапшота НЕ записал (экстракт упал) — но пультовая правка легла ПОВЕРХ него.
      const assistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Coffee helps.',
      });
      await repos.storyState.applyGmStateEdit({
        projectId: project.id,
        sessionId: session.id,
        delta: storyDelta({ stats: [{ id: 'energy', delta: 5 }] }),
      });

      const result = await repos.storyState.truncateForDiscardedMessages({
        projectId: project.id,
        sessionId: session.id,
        discardedAssistantMessageIds: [assistant.id],
      });

      // Хронологический якорь: GM-ревизия создана после выкидываемого сообщения → уходит с веткой.
      expect(result).toEqual({ baseRevision: 0, deletedSnapshots: 1 });
      expect((await repos.storyState.getCurrentSnapshot({ sessionId: session.id }))?.revision).toBe(
        0,
      );
    } finally {
      await cleanup();
    }
  });
});

async function createMigratedRepositories() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);

  return {
    connection: { db },
    repos: createRepositories(db),
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

async function createStoryProject(repos: ReturnType<typeof createRepositories>) {
  const project = await repos.projects.createProject({
    title: 'Morning Story',
    type: 'interactive-story',
    tags: ['story'],
    settings: { story: storyProjectSettings() },
  });
  const session = await repos.sessions.createSession({
    projectId: project.id,
    title: 'Kitchen',
    settings: { story: { sceneSetup: confirmedSceneSetup() } },
  });

  return { project, session };
}

function storyProjectSettings(overrides: Partial<StoryProjectSettings> = {}): StoryProjectSettings {
  return {
    genre: 'slice-of-life',
    premise: 'A grounded morning routine.',
    tone: 'Warm and observant.',
    playerRole: 'The protagonist.',
    narration: 'second-person',
    choicesPerTurn: 3,
    mechanics: {
      profile: 'light',
      templateId: 'slice-of-life',
      stats: [{ id: 'energy', label: 'Energy', min: -3, max: 3, value: 1 }],
    },
    characterAgentsEnabled: false,
    memoryEnabled: true,
    filesEnabled: true,
    ...overrides,
  };
}

function confirmedSceneSetup(
  overrides: Partial<StoryScenePreparation> = {},
): StoryScenePreparation {
  return {
    confirmed: true,
    confirmedAt: '2026-05-25T08:00:00.000Z',
    location: 'Kitchen',
    participants: ['hero'],
    openingSituation: 'Make breakfast before work.',
    possibleDevelopments: [],
    softLengthTarget: {
      unit: 'turns',
      value: null,
      note: '',
    },
    references: {
      fileIds: [],
      memoryItemIds: [],
      storyEntityIds: [],
      storyEventIds: [],
    },
    ...overrides,
  };
}

function storyDelta(overrides: Partial<StoryMechanicsStateDelta> = {}): StoryMechanicsStateDelta {
  return {
    version: 1,
    stats: [],
    flags: [],
    debug: {
      mechanicsUsed: ['stats'],
      rationale: 'Test delta.',
    },
    ...overrides,
  };
}
