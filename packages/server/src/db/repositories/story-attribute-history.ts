import type { Kysely, Transaction } from 'kysely';
import { createId, nowIso } from '../ids';
import type { InfinityDatabase, StoryAttributeHistoryRow } from '../schema';

/**
 * История атрибута (Fix 10-real Шаг 2). Каждая строка — снапшот значения durable-атрибута сущности в
 * момент, когда сцена его создала или изменила, со штампом ординала хребта времени (Ф0). Текущее
 * авторитетное значение держит `story_entities.attributes_json`; эта таблица хранит цепочку прошлых
 * значений по хронологии — точное зеркало `story-relation-history.ts`, но ключ снимка —
 * (entity_id, attribute_key), а поля-значения обычный текст (без jsonb-reach: у атрибута нет
 * держателей знания, только видимость public/private).
 *
 * Запись идёт `*InExecutor` — внутри транзакции завершения сцены, где ординал уже резолвлен швом
 * `applyCompletionReview`.
 */

type StoryAttributeHistoryExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

export type AppendStoryAttributeHistoryInput = {
  readonly projectId: string;
  readonly entityId: string;
  readonly attributeKey: string;
  readonly storyTimeOrdinal: number;
  readonly sourceSessionId: string;
  readonly sourceSceneKey: string;
  readonly op: StoryAttributeHistoryRow['op'];
  readonly value: string;
  readonly visibility: StoryAttributeHistoryRow['visibility'];
  readonly note: string | null;
};

export type ListStoryAttributeHistoryInput = {
  readonly projectId: string;
  readonly entityId: string;
};

export type DeleteStoryAttributeHistoryForSceneInput = {
  readonly projectId: string;
  readonly sourceSceneKey: string;
};

export type DeleteStoryAttributeHistoryForSessionInput = {
  readonly projectId: string;
  readonly sourceSessionId: string;
};

export type StoryAttributeHistoryRepository = {
  listAttributeHistory(input: ListStoryAttributeHistoryInput): Promise<StoryAttributeHistoryRow[]>;
};

const HISTORY_COLUMNS = [
  'id',
  'project_id',
  'entity_id',
  'attribute_key',
  'story_time_ordinal',
  'source_session_id',
  'source_scene_key',
  'op',
  'value',
  'visibility',
  'note',
  'created_at',
] as const;

export async function appendStoryAttributeHistoryInExecutor(
  executor: StoryAttributeHistoryExecutor,
  input: AppendStoryAttributeHistoryInput,
): Promise<StoryAttributeHistoryRow> {
  return executor
    .insertInto('story_attribute_history')
    .values({
      id: createId(),
      project_id: input.projectId,
      entity_id: input.entityId,
      attribute_key: input.attributeKey,
      story_time_ordinal: input.storyTimeOrdinal,
      source_session_id: input.sourceSessionId,
      source_scene_key: input.sourceSceneKey,
      op: input.op,
      value: input.value,
      visibility: input.visibility,
      note: input.note,
      created_at: nowIso(),
    })
    .returning(HISTORY_COLUMNS)
    .executeTakeFirstOrThrow();
}

// Откат сцены (revertScene) инвертирует durable-вклад сцены — историю её правок атрибутов тоже
// снимаем, иначе показ истории врал бы про откатанную сцену.
export async function deleteStoryAttributeHistoryForSceneInExecutor(
  executor: StoryAttributeHistoryExecutor,
  input: DeleteStoryAttributeHistoryForSceneInput,
): Promise<number> {
  const deleted = await executor
    .deleteFrom('story_attribute_history')
    .where('project_id', '=', input.projectId)
    .where('source_scene_key', '=', input.sourceSceneKey)
    .executeTakeFirst();

  return Number(deleted.numDeletedRows ?? 0n);
}

// То же снятие истории, но по source_session_id — ключ отката resetGeneratedData: переименование
// сцены или одноимённые сцены не задевают чужие строки (scene key = title и неуникален).
export async function deleteStoryAttributeHistoryForSessionInExecutor(
  executor: StoryAttributeHistoryExecutor,
  input: DeleteStoryAttributeHistoryForSessionInput,
): Promise<number> {
  const deleted = await executor
    .deleteFrom('story_attribute_history')
    .where('project_id', '=', input.projectId)
    .where('source_session_id', '=', input.sourceSessionId)
    .executeTakeFirst();

  return Number(deleted.numDeletedRows ?? 0n);
}

export function createStoryAttributeHistoryRepository(
  db: Kysely<InfinityDatabase>,
): StoryAttributeHistoryRepository {
  return {
    async listAttributeHistory(input) {
      return db
        .selectFrom('story_attribute_history')
        .select(HISTORY_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('entity_id', '=', input.entityId)
        .orderBy('attribute_key', 'asc')
        .orderBy('story_time_ordinal', 'asc')
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
    },
  };
}
