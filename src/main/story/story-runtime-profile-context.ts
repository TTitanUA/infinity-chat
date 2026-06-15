import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, StoryEntityProfileFieldRow, StoryEntityRow } from '@main/db/schema';
import {
  compareStoryProfilePromptFields,
  formatStoryProfileFieldPromptLine,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import { isStoryProfileFieldGenderScopeApplicable } from '@shared/story-profile-fields';
import type { StoryScenePreparation } from '@shared/story-settings';

export async function loadStoryRuntimeProfileFields(input: {
  readonly kindIds: readonly StoryEntityRow['kind_id'][];
  readonly projectId: string;
  readonly repositories: Repositories;
}): Promise<StoryEntityProfileFieldRow[]> {
  const kindIds = [...new Set(input.kindIds)];
  const fieldGroups = await Promise.all(
    kindIds.map((kindId) =>
      input.repositories.storyProfileFields.listFields({
        kindId,
        projectId: input.projectId,
      }),
    ),
  );

  return fieldGroups.flat();
}

export function collectStoryProfileContextSceneEntityIds(
  sceneSetup: StoryScenePreparation,
): string[] {
  return [
    ...new Set([
      ...sceneSetup.participants,
      ...sceneSetup.actors.map((actor) => actor.entityId),
      ...sceneSetup.npcAgents.map((agent) => agent.entityId),
      ...(sceneSetup.playerRoleEntityId === null ? [] : [sceneSetup.playerRoleEntityId]),
      ...sceneSetup.references.storyEntityIds,
    ]),
  ];
}

export function buildStoryRuntimeProfileContext(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly profileFields: readonly StoryEntityProfileFieldRow[];
  readonly sceneEntityIds: readonly string[];
}): string | null {
  const contextFields = input.profileFields
    .filter((field) => field.is_enabled && field.include_in_context)
    .filter((field) => field.storage_path === `attributes.${field.key}`)
    .sort(
      (left, right) => left.sort_order - right.sort_order || left.label.localeCompare(right.label),
    );

  if (contextFields.length === 0) {
    return null;
  }

  const sceneEntityIds = new Set(input.sceneEntityIds);
  const sceneEntities = input.entities
    .filter((entity) => sceneEntityIds.has(entity.id))
    .filter((entity) => entity.status === 'active' && entity.visibility !== 'private')
    .sort((left, right) => left.label.localeCompare(right.label));
  const schemaFields = contextFields.filter((field) =>
    sceneEntities.some((entity) => isProfileFieldApplicableToEntity(field, entity)),
  );
  const schemaLines = schemaFields
    .map((field) => toPromptField(field))
    .sort(compareStoryProfilePromptFields)
    .map((field) => formatStoryProfileFieldPromptLine(field, { includeRequired: true }));
  const valueLines = sceneEntities
    .map((entity) => formatEntityProfileValues(entity, contextFields))
    .filter((line): line is string => line !== null);

  return [
    'Контекст профилей истории:',
    'Используй эти значения профилей как устойчивые ограничения сцены. Уважай тип/формат/настройки схемы при трактовке чисел, выборов, тегов и текста. Не выводи этот блок как видимую прозу.',
    'Схема:',
    ...(schemaLines.length === 0 ? ['none'] : schemaLines),
    'Значения профилей сущностей сцены:',
    ...(valueLines.length === 0 ? ['none'] : valueLines),
  ].join('\n');
}

function toPromptField(field: StoryEntityProfileFieldRow) {
  return {
    description: field.description,
    fieldType: field.field_type,
    genderScope: field.gender_scope,
    isRequired: field.is_required,
    key: field.key,
    label: field.label,
    promptHint: field.prompt_hint,
    settings: decodeJson<StoryProfilePromptJsonValue>(field.settings_json),
    sortOrder: field.sort_order,
    valueFormat: field.value_format,
  };
}

function formatEntityProfileValues(
  entity: StoryEntityRow,
  fields: readonly StoryEntityProfileFieldRow[],
): string | null {
  const attributes = decodeJson<Record<string, JsonValue>>(entity.attributes_json);
  const values = fields
    .filter((field) => isProfileFieldApplicableToAttributes(field, entity.kind_id, attributes))
    .map((field) => {
      const value = formatAttributeValue(attributes[field.key]);

      return value.length === 0 ? null : `${field.key}=${value}`;
    })
    .filter((value): value is string => value !== null);

  if (values.length === 0) {
    return null;
  }

  return `- ${entity.label} (${entity.ref_slug}) [${entity.kind_id}]: ${values.join('; ')}`;
}

function isProfileFieldApplicableToEntity(
  field: StoryEntityProfileFieldRow,
  entity: StoryEntityRow,
): boolean {
  const attributes = decodeJson<Record<string, JsonValue>>(entity.attributes_json);

  return isProfileFieldApplicableToAttributes(field, entity.kind_id, attributes);
}

function isProfileFieldApplicableToAttributes(
  field: StoryEntityProfileFieldRow,
  entityKindId: StoryEntityRow['kind_id'],
  attributes: Record<string, JsonValue>,
): boolean {
  return (
    field.kind_id === entityKindId &&
    isStoryProfileFieldGenderScopeApplicable(field.gender_scope, attributes.gender)
  );
}

function formatAttributeValue(value: JsonValue | undefined): string {
  if (typeof value === 'string') {
    return normalizeInlineText(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value.map(formatAttributeValue).filter(Boolean).join('; ');
  }

  return '';
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}
