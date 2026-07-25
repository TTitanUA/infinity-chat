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

export type TruncateStoryStateForDiscardedMessagesInput = {
  readonly projectId: string;
  readonly sessionId: string;
  // Ассистентские сообщения выкидываемой ветки. Вызывается ДО удаления сообщений (пока снапшоты
  // хода находимы по source_message_id).
  readonly discardedAssistantMessageIds: readonly string[];
};

export type TruncateStoryStateForDiscardedMessagesResult = {
  readonly baseRevision: number;
  readonly deletedSnapshots: number;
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
  // Откат перегенерации: детерминированное усечение цепочки ревизий по выкидываемой ветке.
  // FK-каскад снимает только снапшоты с source_message_id выкинутых сообщений — GM-ревизии пульта
  // (source_message_id=NULL), легшие ПОВЕРХ хода, оставались верхними, и состояние «застывало»
  // мутированным. Здесь: база = ревизия ПЕРЕД первым снапшотом ветки; удаляем ВСЁ выше базы
  // (включая GM-ревизии; семантика подтверждена — правки поверх выкидываемого хода уходят вместе
  // с ним); инвариант-ассерт «текущая ревизия == база» — fail-loud вместо тихой генерации поверх
  // мутированного стейта. null — ветка не писала состояние (усекать нечего).
  truncateForDiscardedMessages(
    input: TruncateStoryStateForDiscardedMessagesInput,
  ): Promise<TruncateStoryStateForDiscardedMessagesResult | null>;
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

    truncateForDiscardedMessages(input) {
      if (input.discardedAssistantMessageIds.length === 0) {
        return Promise.resolve(null);
      }

      return db.transaction().execute(async (trx) => {
        await lockStoryStateSession(trx, input.sessionId);
        await validateSessionProjectScope(trx, input);

        const discardedIds = [...input.discardedAssistantMessageIds];
        // Снапшоты выкидываемой ветки — по source_message_id (уникален на снапшот хода).
        const branchSnapshots = await trx
          .selectFrom('story_state_snapshots')
          .select(['revision'])
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('source_message_id', 'in', discardedIds)
          .execute();
        // Хронологический якорь ветки: сообщения ещё живы (усечение идёт до deleteMessagesAfter).
        // Ловит GM-ревизии (source NULL), легшие поверх выкидываемого хода, даже когда сам ход
        // снапшота не записал (интерлив «пустой ход → GM-правка → ход со снапшотом»).
        const discardedMessages = await trx
          .selectFrom('messages')
          .select(['created_at'])
          .where('session_id', '=', input.sessionId)
          .where('id', 'in', discardedIds)
          .execute();
        const minBranchRevision =
          branchSnapshots.length === 0
            ? null
            : Math.min(...branchSnapshots.map((row) => row.revision));
        const minDiscardedCreatedAt =
          discardedMessages.length === 0
            ? null
            : discardedMessages
                .map((row) => row.created_at)
                .reduce((left, right) => (left <= right ? left : right));

        // Обречённые ревизии: (а) всё от первого снапшота ветки и выше; (б) GM-ревизии
        // (source_message_id NULL), созданные после начала выкидываемой ветки. Ревизия 0
        // (ленивый rev0-сид, тоже source NULL) неуничтожима.
        const doomed = await trx
          .selectFrom('story_state_snapshots')
          .select(['id', 'revision'])
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where((eb) =>
            eb.or([
              ...(minBranchRevision === null ? [] : [eb('revision', '>=', minBranchRevision)]),
              ...(minDiscardedCreatedAt === null
                ? []
                : [
                    eb.and([
                      eb('source_message_id', 'is', null),
                      eb('revision', '>', 0),
                      eb('created_at', '>=', minDiscardedCreatedAt),
                    ]),
                  ]),
            ]),
          )
          .execute();

        if (doomed.length === 0) {
          // Ветка состояния не писала и поверх неё ничего не легло — усекать нечего.
          return null;
        }

        const doomedIds = doomed.map((row) => row.id);
        // База — максимальная ВЫЖИВАЮЩАЯ ревизия (а не min(ветка)−1): устойчиво к историческим
        // дырам в цепочке от каскада публичного messages:delete среднего хода.
        const survivor = await trx
          .selectFrom('story_state_snapshots')
          .select(['revision'])
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('id', 'not in', doomedIds)
          .orderBy('revision', 'desc')
          .limit(1)
          .executeTakeFirst();

        if (survivor === undefined) {
          throw new RangeError(
            'Story state truncation would delete every revision including the initial one.',
          );
        }

        // Дельты — явным удалением по ветке (не полагаемся на порядок каскадов при последующем
        // удалении сообщений).
        await trx
          .deleteFrom('story_state_deltas')
          .where('session_id', '=', input.sessionId)
          .where('assistant_message_id', 'in', discardedIds)
          .execute();

        await trx
          .deleteFrom('story_state_snapshots')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('id', 'in', doomedIds)
          .execute();

        const current = await getCurrentSnapshotRow(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
        });

        // Инвариант: после усечения текущая ревизия — ровно максимальная выжившая. Несовпадение
        // означает неотслеживаемую ревизию; громкая ошибка лучше тихой генерации поверх
        // мутированного состояния.
        if (current === null || current.revision !== survivor.revision) {
          throw new RangeError(
            `Story state truncation invariant violated: expected revision ${survivor.revision}, got ${current?.revision ?? 'none'}.`,
          );
        }

        return {
          baseRevision: survivor.revision,
          deletedSnapshots: doomed.length,
        };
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
