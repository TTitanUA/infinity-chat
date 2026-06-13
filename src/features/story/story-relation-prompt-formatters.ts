import type { JsonValue } from '@shared/ipc';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
type StoryRelationPromptEntity = {
  readonly attributes?: JsonValue;
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly refSlug: string;
  readonly status: string;
  readonly summary: string;
};

export function formatStoryEntitiesForRelationPrompt(
  entities: readonly StoryRelationPromptEntity[],
): string {
  const lines = entities
    .filter((entity) => entity.status === 'active')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');
      const summary =
        normalizeInlineText(entity.summary) ||
        getFirstRecordText(attributes, [
          'role',
          'function',
          'members_summary',
          'fact',
          'summary',
          'description',
        ]);
      const details = [
        formatStoryRelationEntityReference(entity),
        `refSlug=${entity.refSlug}`,
        `type=${getStoryEntityTypeLabel(entity.kindId)}`,
        `label=${entity.label}`,
        name ? `name=${name}` : '',
        summary ? `summary=${truncateStoryMapText(summary, 160)}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      return `- ${details}`;
    });

  return lines.length > 0 ? lines.join('\n') : '- нет';
}

export function formatStoryRelationEntityReference(
  entity: Pick<StoryRelationPromptEntity, 'id' | 'kindId' | 'label' | 'refSlug'> & {
    readonly attributes?: JsonValue;
  },
): string {
  const attributes = toRecord(entity.attributes);
  const name = getRecordString(attributes, 'name');

  return formatStoryEntityRef({
    id: entity.id,
    kindId: entity.kindId,
    label: entity.label,
    name,
    refSlug: entity.refSlug,
  });
}

export function formatRelationMatrixParticipantCompact(entity: StoryRelationPromptEntity): string {
  const reference = formatStoryRelationEntityReference(entity);
  const attributes = toRecord(entity.attributes);
  const name = getRecordString(attributes, 'name');
  const details = [
    reference,
    `refSlug=${entity.refSlug}`,
    name && name !== entity.label ? `label=${entity.label}` : '',
    getStoryEntityTypeLabel(entity.kindId),
  ]
    .filter(Boolean)
    .join(' | ');

  return details;
}

function getFirstRecordText(record: Record<string, JsonValue>, keys: readonly string[]): string {
  return keys.map((key) => normalizeInlineText(getRecordString(record, key))).find(Boolean) ?? '';
}

function truncateStoryMapText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1).trimEnd()}…` : value;
}

function getStoryEntityTypeLabel(kindId: string): string {
  switch (kindId) {
    case 'character':
      return 'персонаж';
    case 'faction':
      return 'группа';
    case 'item':
      return 'предмет';
    case 'location':
      return 'локация';
    case 'magic-system':
      return 'магия';
    case 'quest':
      return 'линия';
    case 'rule':
      return 'канон';
    case 'species':
      return 'вид';
    default:
      return 'сущность';
  }
}

function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return value;
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
