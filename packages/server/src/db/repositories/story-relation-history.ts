import type { Kysely, Transaction } from 'kysely';
import { createId, nowIso } from '../ids';
import { decodeJson, jsonb } from '../json';
import type { InfinityDatabase, JsonValue, StoryRelationHistoryRow } from '../schema';

/**
 * История связи (Ф2b). Каждая строка — снапшот состояния связи в момент, когда сцена её создала или
 * изменила, со штампом ординала хребта времени (Ф0). Текущее авторитетное значение держит
 * `story_relations`; эта таблица хранит цепочку прошлых состояний по хронологии — основа салиентности
 * (вес выводим из истории, а не из выпиленного `strength`) и человекочитаемого показа истории связи
 * вместо клееного блоба.
 *
 * Запись идёт `*InExecutor` — внутри транзакции завершения сцены, где ординал уже резолвлен швом
 * `applyCompletionReview`. Тот же приём переиспользует Ф4 (история памяти).
 */

type StoryRelationHistoryExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

export type AppendStoryRelationHistoryInput = {
  readonly projectId: string;
  readonly relationId: string;
  readonly storyTimeOrdinal: number;
  readonly sourceSessionId: string;
  readonly sourceSceneKey: string;
  readonly op: StoryRelationHistoryRow['op'];
  readonly relationType: string;
  readonly reachJson: unknown;
  readonly summary: string | null;
};

export type ListStoryRelationHistoryInput = {
  readonly projectId: string;
  readonly relationId: string;
};

export type DeleteStoryRelationHistoryForSceneInput = {
  readonly projectId: string;
  readonly sourceSceneKey: string;
};

export type DeleteStoryRelationHistoryForSessionInput = {
  readonly projectId: string;
  readonly sourceSessionId: string;
};

export type StoryRelationHistoryRepository = {
  listRelationHistory(input: ListStoryRelationHistoryInput): Promise<StoryRelationHistoryRow[]>;
};

const HISTORY_COLUMNS = [
  'id',
  'project_id',
  'relation_id',
  'story_time_ordinal',
  'source_session_id',
  'source_scene_key',
  'op',
  'relation_type',
  'reach_json',
  'summary',
  'created_at',
] as const;

export async function appendStoryRelationHistoryInExecutor(
  executor: StoryRelationHistoryExecutor,
  input: AppendStoryRelationHistoryInput,
): Promise<StoryRelationHistoryRow> {
  const row = await executor
    .insertInto('story_relation_history')
    .values({
      id: createId(),
      project_id: input.projectId,
      relation_id: input.relationId,
      story_time_ordinal: input.storyTimeOrdinal,
      source_session_id: input.sourceSessionId,
      source_scene_key: input.sourceSceneKey,
      op: input.op,
      relation_type: input.relationType,
      reach_json: jsonb(input.reachJson ?? { all: true, holders: [] }),
      summary: input.summary,
      created_at: nowIso(),
    })
    .returning(HISTORY_COLUMNS)
    .executeTakeFirstOrThrow();

  return toHistoryRow(row);
}

// Откат сцены (revertScene) инвертирует durable-вклад сцены — историю её правок связей тоже снимаем,
// иначе показ истории врал бы про откатанную сцену.
export async function deleteStoryRelationHistoryForSceneInExecutor(
  executor: StoryRelationHistoryExecutor,
  input: DeleteStoryRelationHistoryForSceneInput,
): Promise<number> {
  const deleted = await executor
    .deleteFrom('story_relation_history')
    .where('project_id', '=', input.projectId)
    .where('source_scene_key', '=', input.sourceSceneKey)
    .executeTakeFirst();

  return Number(deleted.numDeletedRows ?? 0n);
}

// То же снятие истории, но по source_session_id — ключ отката resetGeneratedData: переименование
// сцены или одноимённые сцены не задевают чужие строки (scene key = title и неуникален).
export async function deleteStoryRelationHistoryForSessionInExecutor(
  executor: StoryRelationHistoryExecutor,
  input: DeleteStoryRelationHistoryForSessionInput,
): Promise<number> {
  const deleted = await executor
    .deleteFrom('story_relation_history')
    .where('project_id', '=', input.projectId)
    .where('source_session_id', '=', input.sourceSessionId)
    .executeTakeFirst();

  return Number(deleted.numDeletedRows ?? 0n);
}

export function createStoryRelationHistoryRepository(
  db: Kysely<InfinityDatabase>,
): StoryRelationHistoryRepository {
  return {
    async listRelationHistory(input) {
      const rows = await db
        .selectFrom('story_relation_history')
        .select(HISTORY_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('relation_id', '=', input.relationId)
        .orderBy('story_time_ordinal', 'asc')
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();

      return rows.map(toHistoryRow);
    },
  };
}

function toHistoryRow(row: StoryRelationHistoryRow): StoryRelationHistoryRow {
  return {
    ...row,
    reach_json: decodeJson<JsonValue>(row.reach_json),
  };
}
