import { sql, type Kysely, type Transaction } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import type { InfinityDatabase, StoryEntityRow, StoryProfileFieldGroupRow } from '@main/db/schema';

export type StoryProfileFieldGroupInput = {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
  readonly isSystem: boolean;
};

export type ListStoryProfileFieldGroupsInput = {
  readonly projectId: string;
  readonly kindId?: StoryEntityRow['kind_id'];
};

export type UpsertStoryProfileFieldGroupsInput = {
  readonly projectId: string;
  readonly groups: readonly StoryProfileFieldGroupInput[];
};

export type CreateStoryProfileFieldGroupInput = {
  readonly projectId: string;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
  readonly isSystem: boolean;
};

export type GetStoryProfileFieldGroupInput = {
  readonly projectId: string;
  readonly groupId: string;
};

export type UpdateStoryProfileFieldGroupLabelInput = {
  readonly projectId: string;
  readonly groupId: string;
  readonly label: string;
};

export type DeleteStoryProfileFieldGroupInput = {
  readonly projectId: string;
  readonly groupId: string;
};

export type DeleteStoryProfileFieldGroupResult = {
  readonly movedFieldCount: number;
};

export type ClearStoryProfileFieldGroupReferencesInput = {
  readonly projectId: string;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly groupKey: string;
};

export type SetStoryProfileFieldGroupOrderInput = {
  readonly projectId: string;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly orderedGroupIds: readonly string[];
};

export type StoryProfileFieldGroupsRepository = {
  listGroups(input: ListStoryProfileFieldGroupsInput): Promise<StoryProfileFieldGroupRow[]>;
  upsertGroups(input: UpsertStoryProfileFieldGroupsInput): Promise<StoryProfileFieldGroupRow[]>;
  createGroup(input: CreateStoryProfileFieldGroupInput): Promise<StoryProfileFieldGroupRow>;
  getGroup(input: GetStoryProfileFieldGroupInput): Promise<StoryProfileFieldGroupRow | null>;
  updateGroupLabel(
    input: UpdateStoryProfileFieldGroupLabelInput,
  ): Promise<StoryProfileFieldGroupRow>;
  /**
   * Удаляет категорию транзакционно ВМЕСТЕ с очисткой ссылок на неё у полей профиля (см.
   * clearFieldGroupReferences) — оба шага в одной db.transaction, чтобы нельзя было увидеть
   * промежуточное состояние (группа удалена, но поля ещё держат протухший settings.group, или
   * наоборот). Возвращает movedFieldCount для DTO ответа сервиса («поля N перейдут в „Прочее“»).
   */
  deleteGroup(
    input: DeleteStoryProfileFieldGroupInput,
  ): Promise<DeleteStoryProfileFieldGroupResult>;
  /** Публичный самостоятельный метод (используется и напрямую в тестах, и как шаг внутри deleteGroup
   * транзакции) — чистит settings.group у полей профиля вида, ссылающихся на удаляемую категорию. */
  clearFieldGroupReferences(input: ClearStoryProfileFieldGroupReferencesInput): Promise<number>;
  /**
   * Пересортировка категорий вида: разрешена ВСЕМ категориям, включая системные — порядок это
   * свойство СПИСКА категорий вида, а не самой категории (в отличие от rename/delete, которые
   * системным категориям запрещены). Решение зафиксировано в ТЗ на вторую итерацию категорий.
   */
  setGroupOrder(input: SetStoryProfileFieldGroupOrderInput): Promise<StoryProfileFieldGroupRow[]>;
};

export function createStoryProfileFieldGroupsRepository(
  db: Kysely<InfinityDatabase>,
): StoryProfileFieldGroupsRepository {
  return {
    listGroups(input) {
      return db
        .selectFrom('story_profile_field_groups')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .$if(input.kindId !== undefined, (query) => query.where('kind_id', '=', input.kindId!))
        .orderBy('sort_order', 'asc')
        .orderBy('key', 'asc')
        .execute();
    },

    async upsertGroups(input) {
      if (input.groups.length === 0) {
        return [];
      }

      const timestamp = nowIso();
      const rows = await db
        .insertInto('story_profile_field_groups')
        .values(
          input.groups.map((group) => ({
            // Детерминированный по (project, kind, key) через сам primary key был бы избыточен —
            // сиды идут через onConflict ниже, поэтому id может быть произвольным (в отличие от
            // SQL-бэкфилла миграции, которому нужна идемпотентность на голом SQL без ON CONFLICT
            // UPDATE).
            id: createId(),
            project_id: input.projectId,
            kind_id: group.kindId,
            key: group.key,
            label: group.label,
            sort_order: group.sortOrder,
            is_system: group.isSystem,
            created_at: timestamp,
            updated_at: timestamp,
          })),
        )
        .onConflict((oc) =>
          oc.columns(['project_id', 'kind_id', 'key']).doUpdateSet((eb) => ({
            label: eb.ref('excluded.label'),
            sort_order: eb.ref('excluded.sort_order'),
            is_system: eb.ref('excluded.is_system'),
            updated_at: eb.ref('excluded.updated_at'),
          })),
        )
        .returningAll()
        .execute();

      return rows.sort(compareProfileFieldGroups);
    },

    createGroup(input) {
      const timestamp = nowIso();

      return db
        .insertInto('story_profile_field_groups')
        .values({
          id: createId(),
          project_id: input.projectId,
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
        .selectFrom('story_profile_field_groups')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.groupId)
        .executeTakeFirst()
        .then((row) => row ?? null);
    },

    updateGroupLabel(input) {
      return db
        .updateTable('story_profile_field_groups')
        .set({ label: input.label, updated_at: nowIso() })
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.groupId)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async clearFieldGroupReferences(input) {
      return clearFieldGroupReferencesWith(db, input);
    },

    async deleteGroup(input) {
      return db.transaction().execute(async (trx) => {
        const group = await trx
          .selectFrom('story_profile_field_groups')
          .selectAll()
          .where('project_id', '=', input.projectId)
          .where('id', '=', input.groupId)
          .executeTakeFirstOrThrow();

        const movedFieldCount = await clearFieldGroupReferencesWith(trx, {
          projectId: input.projectId,
          kindId: group.kind_id,
          groupKey: group.key,
        });

        await trx
          .deleteFrom('story_profile_field_groups')
          .where('project_id', '=', input.projectId)
          .where('id', '=', input.groupId)
          .execute();

        return { movedFieldCount };
      });
    },

    async setGroupOrder(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        for (const [index, groupId] of input.orderedGroupIds.entries()) {
          await trx
            .updateTable('story_profile_field_groups')
            .set({ sort_order: (index + 1) * 10, updated_at: timestamp })
            .where('project_id', '=', input.projectId)
            .where('kind_id', '=', input.kindId)
            .where('id', '=', groupId)
            .execute();
        }

        return trx
          .selectFrom('story_profile_field_groups')
          .selectAll()
          .where('project_id', '=', input.projectId)
          .where('kind_id', '=', input.kindId)
          .orderBy('sort_order', 'asc')
          .orderBy('key', 'asc')
          .execute();
      });
    },
  };
}

/** Общий шаг «очистить settings.group у полей профиля вида, ссылающихся на groupKey» — переиспользуется
 * и публичным методом clearFieldGroupReferences (executor = db), и транзакцией deleteGroup (executor = trx). */
async function clearFieldGroupReferencesWith(
  executor: Kysely<InfinityDatabase> | Transaction<InfinityDatabase>,
  input: ClearStoryProfileFieldGroupReferencesInput,
): Promise<number> {
  const result = await executor
    .updateTable('story_entity_profile_fields')
    .set({
      // jsonb-минус-ключ: settings_json без поля 'group' (сам ключ — литерал, не пользовательский
      // ввод, поэтому безопасен как часть raw-фрагмента без биндинга).
      settings_json: sql`settings_json - 'group'`,
      updated_at: nowIso(),
    })
    .where('project_id', '=', input.projectId)
    .where('kind_id', '=', input.kindId)
    // Kysely-образец для raw-выражения слева от оператора: eb(sql`...`, op, value) внутри фабрики
    // (см. site/docs/recipes/0001-reusable-helpers.md, "sql template tag with ref").
    .where((eb) => eb(sql<string>`settings_json ->> 'group'`, '=', input.groupKey))
    .executeTakeFirst();

  return Number(result.numUpdatedRows ?? 0n);
}

function compareProfileFieldGroups(
  left: StoryProfileFieldGroupRow,
  right: StoryProfileFieldGroupRow,
): number {
  return left.sort_order - right.sort_order || left.key.localeCompare(right.key);
}
