import { createId, nowIso } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { StoryCodexEventWithLinks } from '@main/db/repositories';
import type {
  JsonValue as DatabaseJsonValue,
  StoryAttributeHistoryRow,
  StoryAttributeLibraryGroupRow,
  StoryAttributeLibraryRow,
  StoryEntityKindRow,
  StoryEntityProfileFieldRow,
  StoryEntityRow,
  StoryEventEntityRow,
  StoryProfileFieldGroupRow,
  StoryRelationHistoryRow,
  StoryRelationRow,
  StorySubjectiveStateRow,
  TimestampValue,
} from '@main/db/schema';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import { normalizeStoryAttributeVisibilityMap } from '@shared/story-attribute-visibility';
import { storyEntityKindIdSchema } from '@shared/story-codex';
import { readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import { normalizeStoryReach } from '@shared/story-knowledge-reach';
import { storySubjectiveValueSchema } from '@shared/story-subjective';

export function mapStoryCodexEntityKind(
  row: StoryEntityKindRow,
): IpcResponse<'storyCodex:listEntityKinds'>[number] {
  return {
    id: storyEntityKindIdSchema.parse(row.id),
    label: row.label,
    createdAt: timestampToIso(row.created_at),
  };
}

export function mapStoryCodexEntity(
  row: StoryEntityRow,
): IpcResponse<'storyCodex:listEntities'>[number] {
  if (row.ref_slug.trim().length === 0) {
    throw new RangeError(`Story entity is missing ref_slug: ${row.id}.`);
  }

  const attributes = decodeJson<JsonValue>(row.attributes_json);
  const name = readStoryEntityNameAttribute(attributes);

  return {
    id: row.id,
    projectId: row.project_id,
    kindId: row.kind_id,
    refSlug: row.ref_slug,
    label: row.label,
    ...(name === undefined ? {} : { name }),
    summary: row.summary,
    status: row.status,
    attributes,
    attributeVisibility: normalizeStoryAttributeVisibilityMap(
      decodeJson<JsonValue>(row.attribute_visibility_json),
    ),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

export function mapStoryCodexProfileField(
  row: StoryEntityProfileFieldRow,
): IpcResponse<'storyCodex:listProfileFields'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    kindId: storyEntityKindIdSchema.parse(row.kind_id),
    key: row.key,
    label: row.label,
    description: row.description,
    fieldType: row.field_type,
    valueFormat: row.value_format,
    storagePath: row.storage_path,
    isSystem: row.is_system,
    isEnabled: row.is_enabled,
    isRequired: row.is_required,
    includeInContext: row.include_in_context,
    genderScope: row.gender_scope,
    defaultVisibility: row.default_visibility,
    sortOrder: row.sort_order,
    promptHint: row.prompt_hint,
    settings: decodeJson<JsonValue>(row.settings_json),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

export function mapStoryCodexProfileFieldGroup(
  row: StoryProfileFieldGroupRow,
): IpcResponse<'storyCodex:listProfileFieldGroups'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    kindId: storyEntityKindIdSchema.parse(row.kind_id),
    key: row.key,
    label: row.label,
    sortOrder: row.sort_order,
    isSystem: row.is_system,
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

export function mapStoryAttributeLibraryTemplate(
  row: StoryAttributeLibraryRow,
): IpcResponse<'storyLibrary:listTemplates'>[number] {
  return {
    id: row.id,
    kindId: storyEntityKindIdSchema.parse(row.kind_id),
    key: row.key,
    label: row.label,
    description: row.description,
    fieldType: row.field_type,
    valueFormat: row.value_format,
    genderScope: row.gender_scope,
    defaultVisibility: row.default_visibility,
    includeInContext: row.include_in_context,
    isRequired: row.is_required,
    isNsfw: row.is_nsfw,
    promptHint: row.prompt_hint,
    settings: decodeJson<JsonValue>(row.settings_json),
    sortOrder: row.sort_order,
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

export function mapStoryAttributeLibraryGroup(
  row: StoryAttributeLibraryGroupRow,
): IpcResponse<'storyLibrary:listGroups'>[number] {
  return {
    id: row.id,
    kindId: storyEntityKindIdSchema.parse(row.kind_id),
    key: row.key,
    label: row.label,
    sortOrder: row.sort_order,
    isSystem: row.is_system,
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

export function toStoryCodexDatabaseJsonValue(value: JsonValue): DatabaseJsonValue {
  return JSON.parse(JSON.stringify(value)) as DatabaseJsonValue;
}

/**
 * Ключ новой пользовательской категории (проектной или глобальной библиотечной — общий хелпер для
 * story-codex-service.createProfileFieldGroup и story-attribute-library-service.createGroup):
 * `g_` + normalized createId() (UUID). createId() у нас всегда даёт lowercase hex + дефисы, но
 * нормализация написана defensively (не завязана на текущую реализацию createId) — под серверный
 * regex ключа группы (`^[a-z][a-z0-9_]*$`): lowercase, любой символ вне [a-z0-9_] заменяется на '_',
 * пустой остаток (гипотетический вырожденный случай) — фолбэк на timestamp, чтобы key никогда не
 * был пустой строкой.
 */
export function createStoryProfileFieldGroupKey(): string {
  const normalized = createId()
    .toLocaleLowerCase('en-US')
    .replaceAll(/[^a-z0-9_]/gu, '_');
  const body = normalized.length > 0 ? normalized : String(Date.parse(nowIso()));

  return `g_${body}`;
}

export function mapStoryCodexEvent(
  row: StoryCodexEventWithLinks,
): IpcResponse<'storyCodex:listEvents'>[number] {
  const reach = normalizeStoryReach(decodeJson<JsonValue>(row.reach_json));

  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    sceneKey: row.scene_key,
    storyTime: row.story_time,
    storyTimeOrdinal: row.story_time_ordinal,
    status: row.status,
    summary: row.summary,
    sourceMessageId: row.source_message_id,
    attributes: decodeJson<JsonValue>(row.attributes_json),
    reachJson: { all: reach.all, holders: [...reach.holders] },
    entityLinks: row.entity_links.map(mapStoryCodexEventLink),
    createdAt: timestampToIso(row.created_at),
  };
}

function mapStoryCodexEventLink(
  row: StoryEventEntityRow,
): IpcResponse<'storyCodex:listEvents'>[number]['entityLinks'][number] {
  return {
    eventId: row.event_id,
    entityId: row.entity_id,
    role: row.role,
  };
}

export function mapStoryCodexRelation(
  row: StoryRelationRow,
): IpcResponse<'storyCodex:listRelations'>[number] {
  const reach = normalizeStoryReach(decodeJson<JsonValue>(row.reach_json));

  return {
    id: row.id,
    projectId: row.project_id,
    sourceEntityId: row.source_entity_id,
    targetEntityId: row.target_entity_id,
    relationType: row.relation_type,
    status: row.status,
    reachJson: { all: reach.all, holders: [...reach.holders] },
    attributes: decodeJson<JsonValue>(row.attributes_json),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

export function mapStoryRelationHistoryEntry(
  row: StoryRelationHistoryRow,
): IpcResponse<'storyCodex:listRelationHistory'>[number] {
  const reach = normalizeStoryReach(decodeJson<JsonValue>(row.reach_json));

  return {
    id: row.id,
    projectId: row.project_id,
    relationId: row.relation_id,
    storyTimeOrdinal: row.story_time_ordinal,
    sourceSessionId: row.source_session_id,
    sourceSceneKey: row.source_scene_key,
    op: row.op,
    relationType: row.relation_type,
    reachJson: { all: reach.all, holders: [...reach.holders] },
    summary: row.summary,
    createdAt: timestampToIso(row.created_at),
  };
}

export function mapStoryAttributeHistoryEntry(
  row: StoryAttributeHistoryRow,
): IpcResponse<'storyCodex:listAttributeHistory'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    entityId: row.entity_id,
    attributeKey: row.attribute_key,
    storyTimeOrdinal: row.story_time_ordinal,
    sourceSessionId: row.source_session_id,
    sourceSceneKey: row.source_scene_key,
    op: row.op,
    value: row.value,
    visibility: row.visibility,
    note: row.note,
    createdAt: timestampToIso(row.created_at),
  };
}

export function mapStorySubjectiveStateDto(
  row: StorySubjectiveStateRow,
): IpcResponse<'storyCodex:listEntityPerspectives'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    holderEntityId: row.holder_entity_id,
    targetEntityId: row.target_entity_id,
    kind: row.kind,
    stateKey: row.state_key,
    value: storySubjectiveValueSchema.parse(row.value_json),
    sourceMessageId: row.source_message_id,
    source: row.source,
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

function timestampToIso(value: TimestampValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}
