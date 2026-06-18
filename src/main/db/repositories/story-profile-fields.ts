import type { Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import type {
  InfinityDatabase,
  StoryEntityProfileFieldRow,
  StoryEntityRow,
  JsonValue,
} from '@main/db/schema';

export type StoryProfileFieldInput = {
  readonly aiEditable: boolean;
  readonly description: string;
  readonly fieldType: StoryEntityProfileFieldRow['field_type'];
  readonly includeInContext: boolean;
  readonly genderScope?: StoryEntityProfileFieldRow['gender_scope'];
  readonly defaultVisibility?: StoryEntityProfileFieldRow['default_visibility'];
  readonly isEnabled: boolean;
  readonly isRequired: boolean;
  readonly isSystem: boolean;
  readonly key: string;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly label: string;
  readonly promptHint: string;
  readonly settings: JsonValue;
  readonly sortOrder: number;
  readonly storagePath: string;
  readonly valueFormat: StoryEntityProfileFieldRow['value_format'];
};

export type ListStoryProfileFieldsInput = {
  readonly includeDisabled?: boolean;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly projectId: string;
};

export type UpsertStoryProfileFieldsInput = {
  readonly fields: readonly StoryProfileFieldInput[];
  readonly projectId: string;
};

export type UpdateStoryProfileFieldInput = {
  readonly aiEditable?: boolean;
  readonly description?: string;
  readonly fieldId: string;
  readonly fieldType?: StoryEntityProfileFieldRow['field_type'];
  readonly includeInContext?: boolean;
  readonly genderScope?: StoryEntityProfileFieldRow['gender_scope'];
  readonly defaultVisibility?: StoryEntityProfileFieldRow['default_visibility'];
  readonly isEnabled?: boolean;
  readonly isRequired?: boolean;
  readonly label?: string;
  readonly projectId: string;
  readonly promptHint?: string;
  readonly settings?: JsonValue;
  readonly sortOrder?: number;
  readonly valueFormat?: StoryEntityProfileFieldRow['value_format'];
};

export type StoryProfileFieldsRepository = {
  getField(input: {
    readonly fieldId: string;
    readonly projectId: string;
  }): Promise<StoryEntityProfileFieldRow | null>;
  listFields(input: ListStoryProfileFieldsInput): Promise<StoryEntityProfileFieldRow[]>;
  upsertFields(input: UpsertStoryProfileFieldsInput): Promise<StoryEntityProfileFieldRow[]>;
  updateField(input: UpdateStoryProfileFieldInput): Promise<StoryEntityProfileFieldRow>;
};

export function createStoryProfileFieldsRepository(
  db: Kysely<InfinityDatabase>,
): StoryProfileFieldsRepository {
  return {
    getField(input) {
      return db
        .selectFrom('story_entity_profile_fields')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.fieldId)
        .executeTakeFirst()
        .then((row) => row ?? null);
    },

    listFields(input) {
      return db
        .selectFrom('story_entity_profile_fields')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .where('kind_id', '=', input.kindId)
        .$if(input.includeDisabled !== true, (query) => query.where('is_enabled', '=', true))
        .orderBy('sort_order', 'asc')
        .orderBy('key', 'asc')
        .execute();
    },

    async upsertFields(input) {
      if (input.fields.length === 0) {
        return [];
      }

      const timestamp = nowIso();
      const rows = await db
        .insertInto('story_entity_profile_fields')
        .values(
          input.fields.map((field) => ({
            id: createId(),
            project_id: input.projectId,
            kind_id: field.kindId,
            key: field.key,
            label: field.label,
            description: field.description,
            field_type: field.fieldType,
            value_format: field.valueFormat,
            storage_path: field.storagePath,
            is_system: field.isSystem,
            is_enabled: field.isEnabled,
            is_required: field.isRequired,
            ai_editable: field.aiEditable,
            include_in_context: field.includeInContext,
            gender_scope: field.genderScope ?? 'all',
            default_visibility: field.defaultVisibility ?? 'public',
            sort_order: field.sortOrder,
            prompt_hint: field.promptHint,
            settings_json: jsonb(field.settings),
            created_at: timestamp,
            updated_at: timestamp,
          })),
        )
        .onConflict((oc) =>
          oc.columns(['project_id', 'kind_id', 'key']).doUpdateSet((eb) => ({
            ai_editable: eb.ref('excluded.ai_editable'),
            description: eb.ref('excluded.description'),
            field_type: eb.ref('excluded.field_type'),
            gender_scope: eb.ref('excluded.gender_scope'),
            default_visibility: eb.ref('excluded.default_visibility'),
            include_in_context: eb.ref('excluded.include_in_context'),
            is_required: eb.ref('excluded.is_required'),
            label: eb.ref('excluded.label'),
            prompt_hint: eb.ref('excluded.prompt_hint'),
            settings_json: eb.ref('excluded.settings_json'),
            sort_order: eb.ref('excluded.sort_order'),
            storage_path: eb.ref('excluded.storage_path'),
            updated_at: eb.ref('excluded.updated_at'),
            value_format: eb.ref('excluded.value_format'),
          })),
        )
        .returningAll()
        .execute();

      return rows.sort(compareProfileFields);
    },

    updateField(input) {
      return db
        .updateTable('story_entity_profile_fields')
        .set({
          ...(input.aiEditable === undefined ? {} : { ai_editable: input.aiEditable }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.fieldType === undefined ? {} : { field_type: input.fieldType }),
          ...(input.genderScope === undefined ? {} : { gender_scope: input.genderScope }),
          ...(input.defaultVisibility === undefined
            ? {}
            : { default_visibility: input.defaultVisibility }),
          ...(input.includeInContext === undefined
            ? {}
            : { include_in_context: input.includeInContext }),
          ...(input.isEnabled === undefined ? {} : { is_enabled: input.isEnabled }),
          ...(input.isRequired === undefined ? {} : { is_required: input.isRequired }),
          ...(input.label === undefined ? {} : { label: input.label }),
          ...(input.promptHint === undefined ? {} : { prompt_hint: input.promptHint }),
          ...(input.settings === undefined ? {} : { settings_json: jsonb(input.settings) }),
          ...(input.sortOrder === undefined ? {} : { sort_order: input.sortOrder }),
          ...(input.valueFormat === undefined ? {} : { value_format: input.valueFormat }),
          updated_at: nowIso(),
        })
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.fieldId)
        .returningAll()
        .executeTakeFirstOrThrow();
    },
  };
}

function compareProfileFields(
  left: StoryEntityProfileFieldRow,
  right: StoryEntityProfileFieldRow,
): number {
  return left.sort_order - right.sort_order || left.key.localeCompare(right.key);
}
