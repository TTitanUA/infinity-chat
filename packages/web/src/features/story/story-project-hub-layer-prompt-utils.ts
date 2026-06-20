import type { IpcResponse, JsonValue } from '@shared/ipc';
import {
  compareStoryProfilePromptFields,
  formatStoryProfileFieldPromptLine,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import type { StoryCodexEntity, StoryLayerProfileKindId } from './story-project-hub-map-model';

export type StoryProject = Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>;

export type StoryLayerExtractionCandidate = {
  readonly evidence: string;
  readonly id: string;
  readonly label: string;
  readonly name: string;
};

export type StoryProfileFieldForPrompt = {
  readonly defaultVisibility?: string | null;
  readonly description?: string | null;
  readonly fieldType: string;
  readonly genderScope?: string | null;
  readonly isEnabled: boolean;
  readonly isRequired: boolean;
  readonly key: string;
  readonly label: string;
  readonly promptHint?: string | null;
  readonly settings?: StoryProfilePromptJsonValue | null;
  readonly sortOrder: number;
  readonly valueFormat: string;
};

export const STORY_CHARACTER_CANDIDATES_TOOL_NAME = 'characters.find_candidates';
export const STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME = 'characters.validate_candidates';
export const STORY_CHARACTER_NORMALIZE_TOOL_NAME = 'characters.normalize_profile';
export const STORY_LOCATION_CANDIDATES_TOOL_NAME = 'locations.find_candidates';
export const STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME = 'locations.validate_candidates';
export const STORY_LOCATION_NORMALIZE_TOOL_NAME = 'locations.normalize_profile';
export const STORY_GROUP_CANDIDATES_TOOL_NAME = 'groups.find_candidates';
export const STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME = 'groups.validate_candidates';
export const STORY_GROUP_NORMALIZE_TOOL_NAME = 'groups.normalize_profile';
export const STORY_CANON_CANDIDATES_TOOL_NAME = 'canon.find_candidates';
export const STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME = 'canon.validate_candidates';
export const STORY_CANON_NORMALIZE_TOOL_NAME = 'canon.normalize_profile';
export const STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME = 'storylines.validate_candidates';
export const STORY_STORYLINE_NORMALIZE_TOOL_NAME = 'storylines.normalize_profile';

function getStoryEntityTypeLabel(kindId: StoryCodexEntity['kindId']): string {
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

export function formatExistingCharacterNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'character')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

export function formatExistingLocationNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'location')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

export function formatExistingGroupNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'faction')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

export function formatExistingCanonNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'rule')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

export function formatExistingStorylineNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'quest')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

export function formatExistingNonStorylineNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId !== 'quest')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');
      const typeLabel = getStoryEntityTypeLabel(entity.kindId);

      return `${typeLabel}: ${[entity.label, name].filter(Boolean).join(' / ')}`;
    })
    .filter(Boolean)
    .join('; ');
}

export function formatStoryProfileFieldsForPrompt(
  fields: readonly StoryProfileFieldForPrompt[],
  kindId: StoryLayerProfileKindId = 'character',
): string {
  const activeFields = [...fields]
    .filter((field) => field.isEnabled)
    .sort(compareStoryProfilePromptFields);

  if (activeFields.length === 0) {
    if (kindId === 'rule') {
      return [
        '- name (Название): короткое имя факта канона.',
        '- fact (Факт): точная формулировка принятого факта.',
        '- status (Статус): принято, секрет, гипотеза или отклонено.',
        '- implications (Последствия): что факт ограничивает или меняет.',
      ].join('\n');
    }

    if (kindId === 'faction') {
      return [
        '- name (Название): название группы для нарратива.',
        '- type (Тип): семья, компания друзей, клуб, институция или иной тип.',
        '- members_summary (Участники): кто входит в группу, компактно.',
        '- role (Роль): зачем группа важна истории.',
      ].join('\n');
    }

    if (kindId === 'location') {
      return [
        '- name (Название): название локации для нарратива.',
        '- type (Тип): компактные теги типа места.',
        '- visual (Визуал): SD-friendly видимые признаки места.',
      ].join('\n');
    }

    if (kindId === 'quest') {
      return [
        '- name (Название): название линии истории.',
        '- dramatic_question (Драматический вопрос): открытый вопрос, который сцены проверяют.',
        '- engine (Движок): конфликт, желание, тайна, давление или нерешенная проблема.',
        '- stakes (Ставки): что можно потерять или обрести.',
        '- beats (Биты): старт; проверка; осложнение; перелом; возможный выход.',
        '- resolution_options (Варианты развязки): возможные исходы без жесткого единственного финала.',
        '- related_entities (Связанные сущности): персонажи, группы, локации и канон.',
      ].join('\n');
    }

    return [
      '- name (Имя): имя персонажа для нарратива.',
      '- age (Возраст): возраст отдельно от внешности.',
      '- gender (Пол): пол/гендер.',
    ].join('\n');
  }

  const fieldLines = activeFields.map((field) =>
    formatStoryProfileFieldPromptLine(field, { includeRequired: true }),
  );

  if (activeFields.some((field) => field.defaultVisibility === 'private')) {
    fieldLines.push(
      'Пометка visibility=private — приватное поле: скрытая истина (тайна, секрет, скрытый мотив). Заполняй его честно по смыслу черновика, но НЕ дублируй его содержимое в публичные поля; другие персонажи его не видят, пока оно не раскроется по сюжету.',
    );
  }

  return fieldLines.join('\n');
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, JsonValue>;
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  return typeof value === 'string' ? value.trim() : '';
}
