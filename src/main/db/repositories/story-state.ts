import { sql, type Kysely, type Transaction } from 'kysely';
import {
  applyStoryMechanicsDelta,
  createInitialStoryMechanicsState,
  storyMechanicsStateDeltaSchema,
  storyMechanicsStateSchema,
  type ApplyStoryMechanicsDeltaResult,
  type StoryMechanicsState,
  type StoryMechanicsStateDelta,
} from '@shared/story-state';
import type { StoryProjectSettings, StoryScenePreparation } from '@shared/story-settings';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, StoryStateDeltaRow, StoryStateSnapshotRow } from '../schema';

export type GetOrCreateInitialSnapshotInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly projectSettings: StoryProjectSettings;
  readonly sceneSetup: StoryScenePreparation;
};

export type GetCurrentSnapshotInput = {
  readonly sessionId: string;
  readonly projectId?: string;
};

export type ApplyStoryMechanicsStateDeltaInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly userMessageId: string;
  readonly assistantMessageId: string;
  readonly delta: StoryMechanicsStateDelta;
  readonly baseSnapshotId?: string;
};

export type ApplyStoryMechanicsStateDeltaRepositoryResult = {
  readonly baseSnapshot: StoryStateSnapshotRow;
  readonly snapshot: StoryStateSnapshotRow;
  readonly delta: StoryStateDeltaRow;
  readonly applyResult: ApplyStoryMechanicsDeltaResult;
};

export type ApplyStoryGmStateEditInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly delta: StoryMechanicsStateDelta;
};

export type ApplyStoryGmStateEditRepositoryResult = {
  readonly baseSnapshot: StoryStateSnapshotRow;
  readonly snapshot: StoryStateSnapshotRow;
  readonly applyResult: ApplyStoryMechanicsDeltaResult;
};

export type StoryStateRepository = {
  getOrCreateInitialSnapshot(
    input: GetOrCreateInitialSnapshotInput,
  ): Promise<StoryStateSnapshotRow>;
  getCurrentSnapshot(input: GetCurrentSnapshotInput): Promise<StoryStateSnapshotRow | null>;
  applyDelta(
    input: ApplyStoryMechanicsStateDeltaInput,
  ): Promise<ApplyStoryMechanicsStateDeltaRepositoryResult>;
  // Out-of-band GM edit (no turn/message pair): creates a new immutable snapshot revision off the
  // current one. No delta row (those are NOT NULL message-linked turn provenance); the snapshot
  // revision IS the durable record. Delta-row provenance/rollback is a Ф5 concern.
  applyGmStateEdit(
    input: ApplyStoryGmStateEditInput,
  ): Promise<ApplyStoryGmStateEditRepositoryResult>;
  listDeltasForSession(sessionId: string): Promise<StoryStateDeltaRow[]>;
};

type StoryStateExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

const SNAPSHOT_COLUMNS = [
  'id',
  'project_id',
  'session_id',
  'source_message_id',
  'revision',
  'state_json',
  'created_at',
] as const;

const DELTA_COLUMNS = [
  'id',
  'project_id',
  'session_id',
  'user_message_id',
  'assistant_message_id',
  'base_snapshot_id',
  'resulting_snapshot_id',
  'delta_json',
  'created_at',
] as const;

async function lockStoryStateSession(
  db: Transaction<InfinityDatabase>,
  sessionId: string,
): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(1947337042, hashtext(${sessionId}))`.execute(db);
}

async function getCurrentSnapshotRow(
  db: StoryStateExecutor,
  input: GetCurrentSnapshotInput,
): Promise<StoryStateSnapshotRow | null> {
  const row = await db
    .selectFrom('story_state_snapshots')
    .select(SNAPSHOT_COLUMNS)
    .where('session_id', '=', input.sessionId)
    .$if(input.projectId !== undefined, (query) =>
      query.where('project_id', '=', input.projectId ?? ''),
    )
    .orderBy('revision', 'desc')
    .limit(1)
    .executeTakeFirst();

  return row ?? null;
}

async function validateDeltaMessages(
  db: StoryStateExecutor,
  input: ApplyStoryMechanicsStateDeltaInput,
): Promise<void> {
  const [userMessage, assistantMessage] = await Promise.all([
    db
      .selectFrom('messages')
      .select('id')
      .where('id', '=', input.userMessageId)
      .where('project_id', '=', input.projectId)
      .where('session_id', '=', input.sessionId)
      .where('role', '=', 'user')
      .executeTakeFirst(),
    db
      .selectFrom('messages')
      .select('id')
      .where('id', '=', input.assistantMessageId)
      .where('project_id', '=', input.projectId)
      .where('session_id', '=', input.sessionId)
      .where('role', '=', 'assistant')
      .executeTakeFirst(),
  ]);

  if (userMessage === undefined) {
    throw new RangeError('Story state user message is unavailable.');
  }

  if (assistantMessage === undefined) {
    throw new RangeError('Story state assistant message is unavailable.');
  }
}

async function validateSessionProjectScope(
  db: StoryStateExecutor,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<void> {
  const session = await db
    .selectFrom('sessions')
    .select('id')
    .where('id', '=', input.sessionId)
    .where('project_id', '=', input.projectId)
    .executeTakeFirst();

  if (session === undefined) {
    throw new RangeError('Story state session is unavailable for the requested project.');
  }
}

function parseSnapshotState(snapshot: StoryStateSnapshotRow): StoryMechanicsState {
  return storyMechanicsStateSchema.parse(snapshot.state_json);
}

function parseDelta(delta: StoryMechanicsStateDelta): StoryMechanicsStateDelta {
  return storyMechanicsStateDeltaSchema.parse(delta);
}

export function createStoryStateRepository(db: Kysely<InfinityDatabase>): StoryStateRepository {
  return {
    getOrCreateInitialSnapshot(input) {
      return db.transaction().execute(async (trx) => {
        await lockStoryStateSession(trx, input.sessionId);
        await validateSessionProjectScope(trx, input);

        const existing = await trx
          .selectFrom('story_state_snapshots')
          .select(SNAPSHOT_COLUMNS)
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('revision', '=', 0)
          .executeTakeFirst();

        if (existing !== undefined) {
          return existing;
        }

        const state = createInitialStoryMechanicsState({
          projectSettings: input.projectSettings,
          sceneSetup: input.sceneSetup,
        });

        return trx
          .insertInto('story_state_snapshots')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            source_message_id: null,
            revision: 0,
            state_json: jsonb(state),
            created_at: nowIso(),
          })
          .returning(SNAPSHOT_COLUMNS)
          .executeTakeFirstOrThrow();
      });
    },

    getCurrentSnapshot(input) {
      return getCurrentSnapshotRow(db, input);
    },

    applyDelta(input) {
      return db.transaction().execute(async (trx) => {
        await lockStoryStateSession(trx, input.sessionId);
        await validateDeltaMessages(trx, input);

        const baseSnapshot =
          input.baseSnapshotId === undefined
            ? await getCurrentSnapshotRow(trx, {
                projectId: input.projectId,
                sessionId: input.sessionId,
              })
            : ((await trx
                .selectFrom('story_state_snapshots')
                .select(SNAPSHOT_COLUMNS)
                .where('id', '=', input.baseSnapshotId)
                .where('project_id', '=', input.projectId)
                .where('session_id', '=', input.sessionId)
                .executeTakeFirst()) ?? null);

        if (baseSnapshot === null) {
          throw new RangeError('Story state base snapshot is unavailable.');
        }

        const currentSnapshot = await getCurrentSnapshotRow(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
        });

        if (currentSnapshot?.id !== baseSnapshot.id) {
          throw new RangeError(
            'Story state base snapshot must be the current story state snapshot.',
          );
        }

        const applyResult = applyStoryMechanicsDelta({
          state: parseSnapshotState(baseSnapshot),
          delta: parseDelta(input.delta),
        });
        const timestamp = nowIso();
        const snapshot = await trx
          .insertInto('story_state_snapshots')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            source_message_id: input.assistantMessageId,
            revision: baseSnapshot.revision + 1,
            state_json: jsonb(applyResult.state),
            created_at: timestamp,
          })
          .returning(SNAPSHOT_COLUMNS)
          .executeTakeFirstOrThrow();

        const delta = await trx
          .insertInto('story_state_deltas')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            user_message_id: input.userMessageId,
            assistant_message_id: input.assistantMessageId,
            base_snapshot_id: baseSnapshot.id,
            resulting_snapshot_id: snapshot.id,
            delta_json: jsonb(applyResult.appliedDelta),
            created_at: timestamp,
          })
          .returning(DELTA_COLUMNS)
          .executeTakeFirstOrThrow();

        return {
          baseSnapshot,
          snapshot,
          delta,
          applyResult,
        };
      });
    },

    applyGmStateEdit(input) {
      return db.transaction().execute(async (trx) => {
        await lockStoryStateSession(trx, input.sessionId);
        await validateSessionProjectScope(trx, input);

        const baseSnapshot = await getCurrentSnapshotRow(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
        });

        if (baseSnapshot === null) {
          throw new RangeError('Story state snapshot is unavailable for a GM edit.');
        }

        const applyResult = applyStoryMechanicsDelta({
          state: parseSnapshotState(baseSnapshot),
          delta: parseDelta(input.delta),
        });
        const snapshot = await trx
          .insertInto('story_state_snapshots')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            source_message_id: null,
            revision: baseSnapshot.revision + 1,
            state_json: jsonb(applyResult.state),
            created_at: nowIso(),
          })
          .returning(SNAPSHOT_COLUMNS)
          .executeTakeFirstOrThrow();

        return { baseSnapshot, snapshot, applyResult };
      });
    },

    listDeltasForSession(sessionId) {
      return db
        .selectFrom('story_state_deltas')
        .select(DELTA_COLUMNS)
        .where('session_id', '=', sessionId)
        .orderBy('created_at', 'asc')
        .execute();
    },
  };
}
