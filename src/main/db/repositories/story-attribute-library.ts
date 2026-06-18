import type { Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import type {
  InfinityDatabase,
  JsonValue,
  StoryAttributeLibraryRow,
  StoryEntityRow,
} from '@main/db/schema';

export type StoryAttributeLibraryCreateInput = {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly fieldType: StoryAttributeLibraryRow['field_type'];
  readonly valueFormat: StoryAttributeLibraryRow['value_format'];
  readonly genderScope?: StoryAttributeLibraryRow['gender_scope'];
  readonly defaultVisibility?: StoryAttributeLibraryRow['default_visibility'];
  readonly includeInContext: boolean;
  readonly isRequired: boolean;
  readonly isNsfw: boolean;
  readonly promptHint: string;
  readonly settings: JsonValue;
  readonly sortOrder: number;
};

export type StoryAttributeLibraryUpdateInput = {
  readonly id: string;
  readonly label?: string;
  readonly description?: string;
  readonly fieldType?: StoryAttributeLibraryRow['field_type'];
  readonly valueFormat?: StoryAttributeLibraryRow['value_format'];
  readonly genderScope?: StoryAttributeLibraryRow['gender_scope'];
  readonly defaultVisibility?: StoryAttributeLibraryRow['default_visibility'];
  readonly includeInContext?: boolean;
  readonly isRequired?: boolean;
  readonly isNsfw?: boolean;
  readonly promptHint?: string;
  readonly settings?: JsonValue;
  readonly sortOrder?: number;
};

export type ListStoryAttributeLibraryInput = {
  readonly kindId?: StoryEntityRow['kind_id'];
  /** When false (default), NSFW templates are withheld — the picker of non-NSFW projects. */
  readonly includeNsfw?: boolean;
};

export type StoryAttributeLibraryRepository = {
  listTemplates(input?: ListStoryAttributeLibraryInput): Promise<StoryAttributeLibraryRow[]>;
  getTemplate(input: { readonly id: string }): Promise<StoryAttributeLibraryRow | null>;
  createTemplate(input: StoryAttributeLibraryCreateInput): Promise<StoryAttributeLibraryRow>;
  updateTemplate(input: StoryAttributeLibraryUpdateInput): Promise<StoryAttributeLibraryRow>;
  deleteTemplate(input: { readonly id: string }): Promise<void>;
};

export function createStoryAttributeLibraryRepository(
  db: Kysely<InfinityDatabase>,
): StoryAttributeLibraryRepository {
  return {
    listTemplates(input = {}) {
      return db
        .selectFrom('story_attribute_library')
        .selectAll()
        .$if(input.kindId !== undefined, (query) =>
          query.where('kind_id', '=', input.kindId as StoryEntityRow['kind_id']),
        )
        .$if(input.includeNsfw !== true, (query) => query.where('is_nsfw', '=', false))
        .orderBy('sort_order', 'asc')
        .orderBy('key', 'asc')
        .execute();
    },

    getTemplate(input) {
      return db
        .selectFrom('story_attribute_library')
        .selectAll()
        .where('id', '=', input.id)
        .executeTakeFirst()
        .then((row) => row ?? null);
    },

    createTemplate(input) {
      const timestamp = nowIso();

      return db
        .insertInto('story_attribute_library')
        .values({
          id: createId(),
          kind_id: input.kindId,
          key: input.key,
          label: input.label,
          description: input.description,
          field_type: input.fieldType,
          value_format: input.valueFormat,
          gender_scope: input.genderScope ?? 'all',
          default_visibility: input.defaultVisibility ?? 'public',
          include_in_context: input.includeInContext,
          is_required: input.isRequired,
          is_nsfw: input.isNsfw,
          prompt_hint: input.promptHint,
          settings_json: jsonb(input.settings),
          sort_order: input.sortOrder,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    updateTemplate(input) {
      return db
        .updateTable('story_attribute_library')
        .set({
          ...(input.label === undefined ? {} : { label: input.label }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.fieldType === undefined ? {} : { field_type: input.fieldType }),
          ...(input.valueFormat === undefined ? {} : { value_format: input.valueFormat }),
          ...(input.genderScope === undefined ? {} : { gender_scope: input.genderScope }),
          ...(input.defaultVisibility === undefined
            ? {}
            : { default_visibility: input.defaultVisibility }),
          ...(input.includeInContext === undefined
            ? {}
            : { include_in_context: input.includeInContext }),
          ...(input.isRequired === undefined ? {} : { is_required: input.isRequired }),
          ...(input.isNsfw === undefined ? {} : { is_nsfw: input.isNsfw }),
          ...(input.promptHint === undefined ? {} : { prompt_hint: input.promptHint }),
          ...(input.settings === undefined ? {} : { settings_json: jsonb(input.settings) }),
          ...(input.sortOrder === undefined ? {} : { sort_order: input.sortOrder }),
          updated_at: nowIso(),
        })
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async deleteTemplate(input) {
      await db.deleteFrom('story_attribute_library').where('id', '=', input.id).execute();
    },
  };
}
