import { sql, type Kysely, type Transaction } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import type {
  InfinityDatabase,
  StoryAttributeLibraryGroupRow,
  StoryEntityRow,
} from '@main/db/schema';

/**
 * Глобальный справочник категорий атрибутов библиотеки (миграция 0041) — аналог
 * StoryProfileFieldGroupsRepository, но без project_id (библиотека глобальная). Категория шаблона
 * библиотеки (settings_json.group шаблона story_attribute_library) ссылается на key этой таблицы;
 * при переносе шаблона в проект категория переносится по label в проектный справочник (см.
 * story-attribute-library-service).
 */

export type ListStoryAttributeLibraryGroupsInput = {
  readonly kindId?: StoryEntityRow['kind_id'];
};

export type CreateStoryAttributeLibraryGroupInput = {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
  readonly isSystem: boolean;
};

export type GetStoryAttributeLibraryGroupInput = {
  readonly groupId: string;
};

export type UpdateStoryAttributeLibraryGroupLabelInput = {
  readonly groupId: string;
  readonly label: string;
};

export type DeleteStoryAttributeLibraryGroupInput = {
  readonly groupId: string;
};

export type DeleteStoryAttributeLibraryGroupResult = {
  readonly movedTemplateCount: number;
};

export type ClearStoryAttributeLibraryGroupReferencesInput = {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly groupKey: string;
};

export type SetStoryAttributeLibraryGroupOrderInput = {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly orderedGroupIds: readonly string[];
};

export type StoryAttributeLibraryGroupsRepository = {
  listGroups(
    input?: ListStoryAttributeLibraryGroupsInput,
  ): Promise<StoryAttributeLibraryGroupRow[]>;
  createGroup(
    input: CreateStoryAttributeLibraryGroupInput,
  ): Promise<StoryAttributeLibraryGroupRow>;
  getGroup(
    input: GetStoryAttributeLibraryGroupInput,
  ): Promise<StoryAttributeLibraryGroupRow | null>;
  updateGroupLabel(
    input: UpdateStoryAttributeLibraryGroupLabelInput,
  ): Promise<StoryAttributeLibraryGroupRow>;
  /**
   * Удаляет категорию транзакционно ВМЕСТЕ с очисткой ссылок на неё у шаблонов библиотеки (см.
   * clearTemplateGroupReferences) — оба шага в одной db.transaction, чтобы нельзя было увидеть
   * промежуточное состояние. Возвращает movedTemplateCount для DTO ответа сервиса («шаблоны N
   * останутся без категории»).
   */
  deleteGroup(
    input: DeleteStoryAttributeLibraryGroupInput,
  ): Promise<DeleteStoryAttributeLibraryGroupResult>;
  /** Публичный самостоятельный метод (используется и напрямую в тестах, и как шаг внутри deleteGroup
   * транзакции) — чистит settings_json.group у шаблонов библиотеки этого kind, ссылающихся на
   * удаляемую категорию. */
  clearTemplateGroupReferences(
    input: ClearStoryAttributeLibraryGroupReferencesInput,
  ): Promise<number>;
  /**
   * Пересортировка категорий вида: разрешена ВСЕМ категориям, включая системные — порядок это
   * свойство СПИСКА категорий вида, а не самой категории (симметрично проектной модели).
   */
  setGroupOrder(
    input: SetStoryAttributeLibraryGroupOrderInput,
  ): Promise<StoryAttributeLibraryGroupRow[]>;
};

export function createStoryAttributeLibraryGroupsRepository(
  db: Kysely<InfinityDatabase>,
): StoryAttributeLibraryGroupsRepository {
  return {
    listGroups(input = {}) {
      return db
        .selectFrom('story_attribute_library_groups')
        .selectAll()
        .$if(input.kindId !== undefined, (query) => query.where('kind_id', '=', input.kindId!))
        .orderBy('sort_order', 'asc')
        .orderBy('key', 'asc')
        .execute();
    },

    createGroup(input) {
      const timestamp = nowIso();

      return db
        .insertInto('story_attribute_library_groups')
        .values({
          id: createId(),
          kind_id: input.kindId,
          key: input.key,
          label: input.label,
          sort_order: input.sortOrder,
          is_system: input.isSystem,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    getGroup(input) {
      return db
        .selectFrom('story_attribute_library_groups')
        .selectAll()
        .where('id', '=', input.groupId)
        .executeTakeFirst()
        .then((row) => row ?? null);
    },

    updateGroupLabel(input) {
      return db
        .updateTable('story_attribute_library_groups')
        .set({ label: input.label, updated_at: nowIso() })
        .where('id', '=', input.groupId)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async clearTemplateGroupReferences(input) {
      return clearTemplateGroupReferencesWith(db, input);
    },

    async deleteGroup(input) {
      return db.transaction().execute(async (trx) => {
        const group = await trx
          .selectFrom('story_attribute_library_groups')
          .selectAll()
          .where('id', '=', input.groupId)
          .executeTakeFirstOrThrow();

        const movedTemplateCount = await clearTemplateGroupReferencesWith(trx, {
          kindId: group.kind_id,
          groupKey: group.key,
        });

        await trx
          .deleteFrom('story_attribute_library_groups')
          .where('id', '=', input.groupId)
          .execute();

        return { movedTemplateCount };
      });
    },

    async setGroupOrder(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        for (const [index, groupId] of input.orderedGroupIds.entries()) {
          await trx
            .updateTable('story_attribute_library_groups')
            .set({ sort_order: (index + 1) * 10, updated_at: timestamp })
            .where('kind_id', '=', input.kindId)
            .where('id', '=', groupId)
            .execute();
        }

        return trx
          .selectFrom('story_attribute_library_groups')
          .selectAll()
          .where('kind_id', '=', input.kindId)
          .orderBy('sort_order', 'asc')
          .orderBy('key', 'asc')
          .execute();
      });
    },
  };
}

/** Общий шаг «очистить settings_json.group у шаблонов библиотеки вида, ссылающихся на groupKey» —
 * переиспользуется и публичным методом clearTemplateGroupReferences (executor = db), и транзакцией
 * deleteGroup (executor = trx). */
async function clearTemplateGroupReferencesWith(
  executor: Kysely<InfinityDatabase> | Transaction<InfinityDatabase>,
  input: ClearStoryAttributeLibraryGroupReferencesInput,
): Promise<number> {
  const result = await executor
    .updateTable('story_attribute_library')
    .set({
      // jsonb-минус-ключ: settings_json без поля 'group' (сам ключ — литерал, не пользовательский
      // ввод, поэтому безопасен как часть raw-фрагмента без биндинга).
      settings_json: sql`settings_json - 'group'`,
      updated_at: nowIso(),
    })
    .where('kind_id', '=', input.kindId)
    // Kysely-образец для raw-выражения слева от оператора: eb(sql`...`, op, value) внутри фабрики
    // (см. site/docs/recipes/0001-reusable-helpers.md, "sql template tag with ref").
    .where((eb) => eb(sql<string>`settings_json ->> 'group'`, '=', input.groupKey))
    .executeTakeFirst();

  return Number(result.numUpdatedRows ?? 0n);
}
