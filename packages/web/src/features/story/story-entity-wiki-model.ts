import { resolveAttributeVisibility } from '@shared/story-attribute-visibility';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-character-agents';
import type {
  StoryAttributeVisibility,
  StoryEntityKindId,
  StoryEntityVisibility,
} from '@shared/story-codex';
import { isStoryProfileFieldGenderScopeApplicable } from '@shared/story-profile-fields';
import {
  getStoryProfileFieldGroups,
  resolveStoryProfileFieldGroup,
  type StoryProfileFieldGroupKey,
} from '@shared/story-profile-field-groups';
import { normalizeImportanceNumber } from './story-character-profile-primitives';
import type {
  CharacterAgent,
  CharacterEntity,
  ProfileFieldSchema,
  StoryRelation,
} from './story-character-profile-model';
import {
  buildStoryCharacterPerspectives,
  type PerspectiveState,
  type StoryCharacterPerspectives,
} from './story-character-perspectives-model';

/**
 * Read-only "wiki page" document model for a codex entity (Ф3a character; Ф3c location/faction):
 * the same profile/relations/perspectives/agent data the classic form edits, reshaped into a
 * single readable narrative — grouped sections with connected-text segments instead of 24
 * individual textareas. Pure functions only; no window.infinity calls, no mutation (except
 * `buildEntityAttributePatch`, which builds the PATCH payload for inline edit but does not send
 * it — the screen calls `window.infinity.storyCodex.updateEntity` with the result).
 */

export type StoryEntityWikiLead = {
  readonly age: string;
  readonly gender: string;
  readonly importance: number;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export type StoryEntityWikiFieldSegment = {
  readonly fieldKey: string;
  readonly isEmpty: boolean;
  readonly label: string;
  readonly text: string;
  readonly visibility: StoryAttributeVisibility;
};

export type StoryEntityWikiSection = {
  readonly groupKey: StoryProfileFieldGroupKey;
  readonly label: string;
  readonly segments: readonly StoryEntityWikiFieldSegment[];
};

export type StoryEntityWikiStats = {
  readonly filled: number;
  readonly total: number;
};

export type StoryEntityWikiRelationDirection = 'incoming' | 'outgoing';

export type StoryEntityWikiRelationRow = {
  readonly direction: StoryEntityWikiRelationDirection;
  readonly id: string;
  readonly otherEntityId: string;
  readonly otherLabel: string;
  readonly relationType: string;
};

export type StoryEntityWikiAgent = {
  readonly boundaries: readonly string[];
  readonly displayName: string;
  readonly goals: readonly string[];
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
};

export type StoryEntityWikiDocument = {
  readonly agent: StoryEntityWikiAgent | null;
  readonly kindId: string;
  readonly lead: StoryEntityWikiLead;
  readonly perspectives: StoryCharacterPerspectives;
  readonly relations: readonly StoryEntityWikiRelationRow[];
  readonly sections: readonly StoryEntityWikiSection[];
  readonly stats: StoryEntityWikiStats;
};

const initiativeLabels: Record<StoryInitiativeScale, string> = {
  low: 'сдержанная (вступает по обращению)',
  med: 'обычная',
  high: 'высокая (берёт слово сам)',
};

const voiceLabels: Record<StoryVoiceScale, string> = {
  terse: 'краткая',
  natural: 'обычная',
  verbose: 'развёрнутая',
};

export function describeStoryWikiInitiative(value: StoryInitiativeScale): string {
  return initiativeLabels[value];
}

export function describeStoryWikiVoice(value: StoryVoiceScale): string {
  return voiceLabels[value];
}

export function buildStoryEntityWikiDocument(input: {
  readonly agent: CharacterAgent | null;
  readonly entities: readonly CharacterEntity[];
  readonly entity: CharacterEntity;
  readonly profileFields: readonly ProfileFieldSchema[];
  readonly perspectiveStates: readonly PerspectiveState[];
  readonly relations: readonly StoryRelation[];
}): StoryEntityWikiDocument {
  const { agent, entities, entity, perspectiveStates, profileFields, relations } = input;
  const kindId = entity.kindId;
  const attributes = toRecord(entity.attributes);
  const genderValue = getAttributeString(attributes, 'gender');

  const lead: StoryEntityWikiLead = {
    age: getAttributeString(attributes, 'age'),
    gender: genderValue,
    importance: parseImportance(getAttributeString(attributes, 'importance')),
    name: entity.name?.trim() || entity.label,
    summary: entity.summary,
    visibility: entity.visibility,
  };

  // Отсортировано по sortOrder один раз здесь: и сегменты, и группировка по секциям должны видеть
  // поля в этом порядке (буквально порядок полей внутри группы на вики-странице). LEAD_FIELD_KEYS
  // общий для всех видов: у location/faction полей age/gender нет среди profileFields вовсе,
  // поэтому фильтр по ним безвреден и там.
  const bodyFields = profileFields
    .filter(
      (field) =>
        field.storagePath === `attributes.${field.key}` &&
        !LEAD_FIELD_KEYS.has(field.key) &&
        isStoryProfileFieldGenderScopeApplicable(field.genderScope, genderValue),
    )
    .slice()
    .sort((left, right) => left.sortOrder - right.sortOrder);

  const segments = bodyFields.map((field) => buildFieldSegment(field, attributes, entity));

  const sections = buildSections(kindId, bodyFields, segments);
  const stats: StoryEntityWikiStats = {
    filled: segments.filter((segment) => !segment.isEmpty).length,
    total: segments.length,
  };

  const relationRows = buildRelationRows({
    characterId: entity.id,
    entities,
    relations,
  });

  const perspectives = buildStoryCharacterPerspectives({
    entityId: entity.id,
    entities,
    states: perspectiveStates,
  });

  const wikiAgent: StoryEntityWikiAgent | null =
    agent !== null && agent.enabled
      ? {
          boundaries: agent.boundaries,
          displayName: agent.displayName,
          goals: agent.goals,
          initiative: agent.initiative,
          voice: agent.voice,
        }
      : null;

  return {
    agent: wikiAgent,
    kindId,
    lead,
    perspectives,
    relations: relationRows,
    sections,
    stats,
  };
}

// Системные поля лида (имя/возраст/пол/метка) не попадают в группируемые секции документа — они уже
// показаны в шапке вики. `label`-поле (entity.label, не attributes.label) сюда не долетает вовсе,
// т.к. фильтр выше требует storagePath === 'attributes.<key>'.
const LEAD_FIELD_KEYS: ReadonlySet<string> = new Set(['name', 'age', 'gender']);

function buildFieldSegment(
  field: ProfileFieldSchema,
  attributes: Readonly<Record<string, unknown>>,
  entity: CharacterEntity,
): StoryEntityWikiFieldSegment {
  const rawValue = attributes[field.key];
  const text = formatFieldValue(rawValue, field);
  const visibility = resolveAttributeVisibility(
    { key: field.key, defaultVisibility: field.defaultVisibility },
    { attributeVisibility: entity.attributeVisibility },
  );

  return {
    fieldKey: field.key,
    isEmpty: text.trim().length === 0,
    label: field.label,
    text,
    visibility,
  };
}

function formatFieldValue(value: unknown, field: ProfileFieldSchema): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    const separator = getTagListSeparator(field.settings);

    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter((item) => item.length > 0)
      .join(separator);
  }

  return '';
}

function getTagListSeparator(settings: unknown): string {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return '; ';
  }

  const separator = (settings as Record<string, unknown>).separator;

  return typeof separator === 'string' && separator.length > 0 ? separator : '; ';
}

function buildSections(
  kindId: string,
  fields: readonly ProfileFieldSchema[],
  segments: readonly StoryEntityWikiFieldSegment[],
): readonly StoryEntityWikiSection[] {
  const segmentByKey = new Map(segments.map((segment) => [segment.fieldKey, segment]));
  const bucket = new Map<StoryProfileFieldGroupKey, StoryEntityWikiFieldSegment[]>();

  for (const field of fields) {
    const segment = segmentByKey.get(field.key);

    if (segment === undefined) {
      continue;
    }

    const groupKey = resolveStoryProfileFieldGroup(field, kindId);
    const existing = bucket.get(groupKey);

    if (existing === undefined) {
      bucket.set(groupKey, [segment]);
    } else {
      existing.push(segment);
    }
  }

  return getStoryProfileFieldGroups(kindId)
    .filter((group) => (bucket.get(group.key)?.length ?? 0) > 0)
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((group) => ({
      groupKey: group.key,
      label: group.label,
      segments: bucket.get(group.key) ?? [],
    }));
}

function buildRelationRows(input: {
  readonly characterId: string;
  readonly entities: readonly CharacterEntity[];
  readonly relations: readonly StoryRelation[];
}): readonly StoryEntityWikiRelationRow[] {
  const { characterId, entities, relations } = input;
  const labelById = new Map(
    entities.map((candidate) => [candidate.id, candidate.name?.trim() || candidate.label]),
  );

  return relations
    .filter(
      (relation) =>
        relation.sourceEntityId === characterId || relation.targetEntityId === characterId,
    )
    .map((relation) => {
      const isOutgoing = relation.sourceEntityId === characterId;
      const otherEntityId = isOutgoing ? relation.targetEntityId : relation.sourceEntityId;

      return {
        direction: isOutgoing ? 'outgoing' : 'incoming',
        id: relation.id,
        otherEntityId,
        otherLabel: labelById.get(otherEntityId) ?? 'Неизвестная сущность',
        relationType: relation.relationType,
      } satisfies StoryEntityWikiRelationRow;
    });
}

function parseImportance(value: string): number {
  const parsed = Number.parseInt(value, 10);

  return Number.isFinite(parsed) ? parsed : 0;
}

// Лид читает age/gender/importance напрямую из attributes (не через profileFields), поэтому
// нормализует value так же широко, как normalizeCharacterAttributes делает для классической формы:
// importance в БД хранится числом (JSON), не строкой — узкая typeof==='string' проверка молча
// теряла бы важность (баг, пойманный на живом прогоне: показывало 0/5 вместо реальных 3/5).
function getAttributeString(attributes: Readonly<Record<string, unknown>>, key: string): string {
  const value = attributes[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return '';
}

function toRecord(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : {};
}

/* ------------------------------------------------------------------ */
/* Инлайн-редактирование сегмента (Ф3c) и лида (Ф0-снос классики)      */
/* ------------------------------------------------------------------ */

// Легаси-ключи статусной модели сущностей (снесена из UI раньше, см. story-codex-drawer-model.ts
// history): классические createCharacterAttributes/createLocationAttributes/createGroupAttributes
// вычищали их при каждом сохранении, чтобы БД не консервировала мусор из старых проектов. Вики —
// теперь единственная поверхность сохранения сущности, поэтому оба её патча (сегмент и лид) обязаны
// повторить эту чистку, иначе она тихо перестанет применяться и легаси-ключи начнут переживать
// каждое сохранение неограниченно (см. project-screen.test.tsx: «legacy поля не переписываются»).
const LEGACY_STATUS_ATTRIBUTE_KEYS: readonly string[] = ['profileStatus', 'status'];

function stripLegacyStatusAttributes(attributes: Record<string, unknown>): Record<string, unknown> {
  for (const key of LEGACY_STATUS_ATTRIBUTE_KEYS) {
    delete attributes[key];
  }

  return attributes;
}

/**
 * Строит патч для `storyCodex:updateEntity` при инлайн-сохранении одного сегмента вики.
 * Канал НА СЕРВЕРЕ затирает `attributes`/`attributeVisibility` целиком (нет per-key merge), поэтому
 * патч ОБЯЗАН нести полный клон текущего состояния сущности плюс одно изменённое поле — иначе
 * сохранение одного атрибута молча стирает все остальные. Никакой нормализации чужих ключей: числа,
 * массивы и прочие атрибуты уходят как лежали в `entity.attributes`.
 */
export function buildEntityAttributePatch(input: {
  readonly entity: CharacterEntity;
  readonly fieldKey: string;
  readonly value: string;
  readonly visibility: StoryAttributeVisibility;
}): {
  readonly attributes: Record<string, unknown>;
  readonly attributeVisibility: Record<string, StoryAttributeVisibility>;
} {
  const { entity, fieldKey, value, visibility } = input;

  const attributes: Record<string, unknown> = { ...toRecord(entity.attributes) };
  attributes[fieldKey] = value.trim();
  stripLegacyStatusAttributes(attributes);

  const attributeVisibility: Record<string, StoryAttributeVisibility> = {
    ...normalizeAttributeVisibilityRecord(entity.attributeVisibility),
  };
  attributeVisibility[fieldKey] = visibility;

  return { attributes, attributeVisibility };
}

export type StoryEntityWikiLeadEditInput = {
  readonly age: string;
  readonly gender: string;
  readonly importance: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

/**
 * Строит патч для `storyCodex:updateEntity` при сохранении инлайн-редактора шапки (лида) вики.
 * Та же готча полного клона attributes, что и у buildEntityAttributePatch (сервер затирает
 * attributes целиком) — плюс системные лид-поля (name/age/gender/importance для character; только
 * name для location/faction, как в классической форме). importance пишется ЧИСЛОМ с clamp 0..5
 * (normalizeImportanceNumber — та же функция, что классический createCharacterAttributes
 * использовал через normalizeImportanceInput): пустая строка важности не должна тихо стать NaN,
 * а должна стать 0, как и раньше.
 */
export function buildEntityLeadPatch(input: {
  readonly entity: CharacterEntity;
  readonly kindId: string;
  readonly lead: StoryEntityWikiLeadEditInput;
}): {
  readonly attributes: Record<string, unknown>;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
} {
  const { entity, kindId, lead } = input;

  const attributes: Record<string, unknown> = { ...toRecord(entity.attributes) };
  attributes.name = lead.name.trim();

  if (kindId === 'character') {
    attributes.age = lead.age.trim();
    attributes.gender = lead.gender.trim();
    attributes.importance = normalizeImportanceNumber(lead.importance);
  }

  stripLegacyStatusAttributes(attributes);

  return {
    attributes,
    summary: lead.summary.trim(),
    visibility: lead.visibility,
  };
}

function normalizeAttributeVisibilityRecord(
  value: unknown,
): Readonly<Record<string, StoryAttributeVisibility>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, StoryAttributeVisibility> = {};

  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw === 'public' || raw === 'private') {
      result[key] = raw;
    }
  }

  return result;
}

/* ------------------------------------------------------------------ */
/* Оглавление кодекса (используется экраном вики для панели навигации) */
/* ------------------------------------------------------------------ */

export type StoryCodexTocEntity = {
  readonly id: string;
  readonly kindId: StoryEntityKindId;
  readonly label: string;
};

export type StoryCodexTocGroup = {
  readonly kindId: StoryEntityKindId;
  readonly items: readonly StoryCodexTocEntity[];
  readonly label: string;
};

const CODEX_KIND_ORDER: readonly StoryEntityKindId[] = [
  'character',
  'faction',
  'location',
  'rule',
  'quest',
  'item',
  'species',
  'magic-system',
];

const CODEX_KIND_LABELS: Record<StoryEntityKindId, string> = {
  character: 'Персонажи',
  faction: 'Группы',
  item: 'Предметы',
  location: 'Локации',
  'magic-system': 'Магия',
  quest: 'Линии',
  rule: 'Канон',
  species: 'Виды',
};

/**
 * Groups codex entities by kind for the wiki TOC, in a fixed narrative order (characters first),
 * optionally filtered by a case-insensitive label search. Empty groups are dropped.
 */
export type StoryCodexTocSourceEntity = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly name?: string | undefined;
};

export function buildStoryCodexToc(
  entities: readonly StoryCodexTocSourceEntity[],
  searchQuery = '',
): readonly StoryCodexTocGroup[] {
  const query = searchQuery.trim().toLocaleLowerCase('ru-RU');
  const byKind = new Map<StoryEntityKindId, StoryCodexTocEntity[]>();

  for (const entity of entities) {
    if (!isStoryEntityKindId(entity.kindId)) {
      continue;
    }

    const label = entity.name?.trim() || entity.label;

    if (query.length > 0 && !label.toLocaleLowerCase('ru-RU').includes(query)) {
      continue;
    }

    const item: StoryCodexTocEntity = { id: entity.id, kindId: entity.kindId, label };
    const existing = byKind.get(entity.kindId);

    if (existing === undefined) {
      byKind.set(entity.kindId, [item]);
    } else {
      existing.push(item);
    }
  }

  return CODEX_KIND_ORDER.filter((kindId) => (byKind.get(kindId)?.length ?? 0) > 0).map(
    (kindId) => ({
      items: (byKind.get(kindId) ?? []).sort((left, right) =>
        left.label.localeCompare(right.label),
      ),
      kindId,
      label: CODEX_KIND_LABELS[kindId],
    }),
  );
}

function isStoryEntityKindId(value: string): value is StoryEntityKindId {
  return (Object.keys(CODEX_KIND_LABELS) as readonly string[]).includes(value);
}
