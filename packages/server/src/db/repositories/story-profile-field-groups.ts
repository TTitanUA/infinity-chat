import type { Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import type { InfinityDatabase, StoryEntityRow, StoryProfileFieldGroupRow } from '@main/db/schema';

export type StoryProfileFieldGroupInput = {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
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
};

export type StoryProfileFieldGroupsRepository = {
  listGroups(input: ListStoryProfileFieldGroupsInput): Promise<StoryProfileFieldGroupRow[]>;
  upsertGroups(input: UpsertStoryProfileFieldGroupsInput): Promise<StoryProfileFieldGroupRow[]>;
  createGroup(input: CreateStoryProfileFieldGroupInput): Promise<StoryProfileFieldGroupRow>;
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
            created_at: timestamp,
            updated_at: timestamp,
          })),
        )
        .onConflict((oc) =>
          oc.columns(['project_id', 'kind_id', 'key']).doUpdateSet((eb) => ({
            label: eb.ref('excluded.label'),
            sort_order: eb.ref('excluded.sort_order'),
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
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },
  };
}

function compareProfileFieldGroups(
  left: StoryProfileFieldGroupRow,
  right: StoryProfileFieldGroupRow,
): number {
  return left.sort_order - right.sort_order || left.key.localeCompare(right.key);
}
