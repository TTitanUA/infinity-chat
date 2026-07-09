import type { IpcResponse } from '@shared/ipc';
import { resolveAttributeVisibility } from '@shared/story-attribute-visibility';
import type { StoryAttributeVisibility, StoryEntityKindId } from '@shared/story-codex';
import {
  collectStoryOrphanAttributeKeys,
  formatStoryOrphanAttributeValue,
} from '@shared/story-orphan-attributes';
import { isStoryProfileFieldGenderScopeApplicable } from '@shared/story-profile-fields';
import { getStoryProfileFieldGroupKey } from '@shared/story-profile-field-groups';
import { normalizeImportanceNumber } from './story-character-profile-primitives';
import type {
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

/* ------------------------------------------------------------------ */
/* История атрибутов (Fix 10-real Шаг 2b)                              */
/* ------------------------------------------------------------------ */

export type StoryAttributeHistoryEntry = IpcResponse<'storyCodex:listAttributeHistory'>[number];

/**
 * Хронологический показ истории атрибута: зеркалит `orderRelationHistoryForDisplay` из
 * `story-relation-screen-model.ts` — новейшее сверху (storyTimeOrdinal desc, при равенстве
 * createdAt desc).
 */
export function orderAttributeHistoryForDisplay(
  entries: readonly StoryAttributeHistoryEntry[],
): readonly StoryAttributeHistoryEntry[] {
  return [...entries].sort((left, right) => {
    if (left.storyTimeOrdinal !== right.storyTimeOrdinal) {
      return right.storyTimeOrdinal - left.storyTimeOrdinal;
    }

    return right.createdAt.localeCompare(left.createdAt);
  });
}

export type StoryAttributeHistoryGroup = {
  readonly attributeKey: string;
  readonly entries: readonly StoryAttributeHistoryEntry[];
};

/**
 * Группирует снимки истории по ключу атрибута (одна сущность копит историю сразу нескольких
 * durable-полей одновременно) — каждая группа отсортирована `orderAttributeHistoryForDisplay`,
 * группы идут по attributeKey asc (стабильно).
 */
export function groupAttributeHistoryByKey(
  entries: readonly StoryAttributeHistoryEntry[],
): readonly StoryAttributeHistoryGroup[] {
  const bucket = new Map<string, StoryAttributeHistoryEntry[]>();

  for (const entry of entries) {
    const existing = bucket.get(entry.attributeKey);

    if (existing === undefined) {
      bucket.set(entry.attributeKey, [entry]);
    } else {
      existing.push(entry);
    }
  }

  return [...bucket.keys()]
    .sort((left, right) => left.localeCompare(right))
    .map((attributeKey) => ({
      attributeKey,
      entries: orderAttributeHistoryForDisplay(bucket.get(attributeKey) ?? []),
    }));
}

export function formatAttributeHistoryOp(op: StoryAttributeHistoryEntry['op']): string {
  return op === 'create' ? 'Создан' : 'Изменён';
}

export type StoryEntityWikiLead = {
  readonly age: string;
  readonly gender: string;
  readonly importance: number;
  readonly name: string;
  readonly summary: string;
};

export type StoryEntityWikiFieldSegment = {
  readonly fieldKey: string;
  readonly isEmpty: boolean;
  // Атрибут-сирота (ключ без поля профиля вида, обычно из извлечения соавтором): рендерится в
  // «Прочем» с редактированием/удалением/переименованием ключа; label — сам ключ.
  readonly isOrphan: boolean;
  readonly label: string;
  readonly text: string;
  readonly visibility: StoryAttributeVisibility;
};

export type StoryEntityWikiSection = {
  readonly groupKey: string;
  readonly label: string;
  readonly segments: readonly StoryEntityWikiFieldSegment[];
};

/** Категория как её видит сборка секций вики — узкий срез DTO справочника (`storyCodex:
 * listProfileFieldGroups`), достаточный для группировки/сортировки/подписи секции. */
export type StoryEntityWikiGroupSource = {
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
};

// Виртуальная секция для полей без группы (settings.group отсутствует/не совпал ни с одной
// категорией справочника — легаси-поле, чужой проект, гонка с удалённой категорией) — всегда в
// конце документа, категорией из данных не является.
const UNGROUPED_SECTION_KEY = '__ungrouped';
const UNGROUPED_SECTION_LABEL = 'Прочее';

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

export type StoryEntityWikiDocument = {
  readonly kindId: string;
  readonly lead: StoryEntityWikiLead;
  readonly perspectives: StoryCharacterPerspectives;
  readonly relations: readonly StoryEntityWikiRelationRow[];
  readonly sections: readonly StoryEntityWikiSection[];
  readonly stats: StoryEntityWikiStats;
};

export function buildStoryEntityWikiDocument(input: {
  readonly entities: readonly CharacterEntity[];
  readonly entity: CharacterEntity;
  readonly groups: readonly StoryEntityWikiGroupSource[];
  readonly profileFields: readonly ProfileFieldSchema[];
  readonly perspectiveStates: readonly PerspectiveState[];
  readonly relations: readonly StoryRelation[];
}): StoryEntityWikiDocument {
  const { entities, entity, groups, perspectiveStates, profileFields, relations } = input;
  const kindId = entity.kindId;
  // Легаси-миграция quest (Ф3d, перенесена из снесённого story-storyline-screen-model.ts): старые
  // проекты хранят значения под легаси-ключами (question/conflict/…) — документ должен показать их
  // в новых сегментах (dramatic_question/engine/…), а не молча пустовать. canon специальной миграции
  // не имеет — общий легаси-блоклист (profileStatus) применяется в патчах ниже для всех видов.
  const attributes =
    kindId === 'quest'
      ? migrateStoryQuestLegacyAttributes(toRecord(entity.attributes))
      : toRecord(entity.attributes);
  const genderValue = getAttributeString(attributes, 'gender');

  const lead: StoryEntityWikiLead = {
    age: getAttributeString(attributes, 'age'),
    gender: genderValue,
    importance: parseImportance(getAttributeString(attributes, 'importance')),
    name: entity.name?.trim() || entity.label,
    summary: entity.summary,
  };

  // Отсортировано по sortOrder один раз здесь: и сегменты, и группировка по секциям должны видеть
  // поля в этом порядке (буквально порядок полей внутри группы на вики-странице). LEAD_FIELD_KEYS
  // общий для всех видов: у location/faction полей age/gender нет среди profileFields вовсе,
  // поэтому фильтр по ним безвреден и там.
  const bodyFields = profileFields
    .filter(
      (field) =>
        // Экран грузит поля с includeDisabled (ключи выключенных нужны для вычисления сирот
        // ниже), но сегменты строятся только по включённым — выключенное поле на вики невидимо.
        field.isEnabled &&
        field.storagePath === `attributes.${field.key}` &&
        !LEAD_FIELD_KEYS.has(field.key) &&
        isStoryProfileFieldGenderScopeApplicable(field.genderScope, genderValue),
    )
    .slice()
    .sort((left, right) => left.sortOrder - right.sortOrder);

  const segments = bodyFields.map((field) => buildFieldSegment(field, attributes, entity));
  // Атрибуты-сироты (пойман UI-смоуком «Ярмарка»: draft.extract пишет вольные LLM-ключи, которых
  // нет среди полей вида — goal/items/abilities у Ивги были невидимы и нередактируемы). Ключ
  // сироты сравнивается со ВСЕМИ полями вида (не только bodyFields): выключенное или лид-поле —
  // всё ещё поле, его атрибут не сирота. Видимость — private по умолчанию (см. shared-модуль).
  const orphanSegments = collectStoryOrphanAttributeKeys({
    attributes,
    fieldKeys: new Set(profileFields.map((field) => field.key)),
  }).map((key): StoryEntityWikiFieldSegment => {
    return {
      fieldKey: key,
      isEmpty: false,
      isOrphan: true,
      label: key,
      text: formatStoryOrphanAttributeValue(attributes[key]),
      visibility: resolveAttributeVisibility(
        { key },
        { attributeVisibility: entity.attributeVisibility },
      ),
    };
  });

  const sections = buildSections(groups, bodyFields, segments, orphanSegments);
  const stats: StoryEntityWikiStats = {
    filled: segments.filter((segment) => !segment.isEmpty).length + orphanSegments.length,
    total: segments.length + orphanSegments.length,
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

  return {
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
    isOrphan: false,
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

/**
 * Группирует сегменты по `field.settings.group` (произвольная строка из данных, БЕЗ фолбэка по
 * ключу поля — резолвер по словарю снесён вместе со словарями). Секции строятся из категорий
 * справочника проекта (`groups`), у которых нашёлся хотя бы один сегмент, отсортированных по
 * sortOrder (затем по key для стабильности при равном sortOrder). Поля с отсутствующей/неизвестной
 * (не входящей в `groups`) группой — легаси-поле без миграции, чужой проект, гонка с удалённой
 * категорией — попадают в виртуальную секцию «Прочее» в САМОМ КОНЦЕ документа.
 */
function buildSections(
  groups: readonly StoryEntityWikiGroupSource[],
  fields: readonly ProfileFieldSchema[],
  segments: readonly StoryEntityWikiFieldSegment[],
  orphanSegments: readonly StoryEntityWikiFieldSegment[],
): readonly StoryEntityWikiSection[] {
  const segmentByKey = new Map(segments.map((segment) => [segment.fieldKey, segment]));
  const groupKeysInCatalog = new Set(groups.map((group) => group.key));
  const bucket = new Map<string, StoryEntityWikiFieldSegment[]>();

  for (const field of fields) {
    const segment = segmentByKey.get(field.key);

    if (segment === undefined) {
      continue;
    }

    const explicitGroupKey = getStoryProfileFieldGroupKey(field.settings);
    const groupKey =
      explicitGroupKey !== null && groupKeysInCatalog.has(explicitGroupKey)
        ? explicitGroupKey
        : UNGROUPED_SECTION_KEY;
    const existing = bucket.get(groupKey);

    if (existing === undefined) {
      bucket.set(groupKey, [segment]);
    } else {
      existing.push(segment);
    }
  }

  const catalogSections = groups
    .filter((group) => (bucket.get(group.key)?.length ?? 0) > 0)
    .slice()
    .sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key))
    .map((group) => ({
      groupKey: group.key,
      label: group.label,
      segments: bucket.get(group.key) ?? [],
    }));
  // Сироты — в конец «Прочего», после полей-без-группы: секция объединяет всё, что не легло в
  // категории справочника, но поля (со схемой) идут первыми.
  const ungroupedSegments = [...(bucket.get(UNGROUPED_SECTION_KEY) ?? []), ...orphanSegments];

  return ungroupedSegments.length === 0
    ? catalogSections
    : [
        ...catalogSections,
        { groupKey: UNGROUPED_SECTION_KEY, label: UNGROUPED_SECTION_LABEL, segments: ungroupedSegments },
      ];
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
        // Вики — витрина ЖИВОГО кодекса: архивная связь здесь выглядела бы как несработавшая
        // архивация (тот же гард, что buildStoryCodexToc несёт для сущностей). Экран сегодня зовёт
        // listRelations без includeArchived (сервер и так их не отдаёт), но модель не должна
        // полагаться на это молча — фильтр здесь страхует от будущего вызова с includeArchived.
        relation.status === 'active' &&
        (relation.sourceEntityId === characterId || relation.targetEntityId === characterId),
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
//
// ГОТЧА (Ф3d): `attributes.status` у rule (канона) — это НЕ легаси, а живое доменное поле «Статус
// факта канона» (принято/секрет/гипотеза/отклонено, сид story-profile-field-seeds-canon.ts) —
// омоним легаси-ключа старой статусной модели других видов. Вычищать его для rule нельзя: каждое
// сохранение стёрло бы выбранный статус факта. quest тоже использовал `status` как легаси-алиас
// своего текущего `state` — там его вычищает migrateStoryQuestLegacyAttributes ДО этой функции
// (двойное delete безвредно), поэтому quest не нужно исключать явно.
const LEGACY_STATUS_ATTRIBUTE_KEYS: readonly string[] = ['profileStatus', 'status'];
const LEGACY_STATUS_ATTRIBUTE_KEYS_EXCLUDING_STATUS: readonly string[] = ['profileStatus'];

function stripLegacyStatusAttributes(
  attributes: Record<string, unknown>,
  kindId: string,
): Record<string, unknown> {
  const keysToStrip =
    kindId === 'rule' ? LEGACY_STATUS_ATTRIBUTE_KEYS_EXCLUDING_STATUS : LEGACY_STATUS_ATTRIBUTE_KEYS;

  for (const key of keysToStrip) {
    delete attributes[key];
  }

  return attributes;
}

// Легаси-миграция quest (Ф3d, перенесена из снесённого story-storyline-screen-model.ts): старые
// ключи атрибутов линии истории → текущие. Каждый новый ключ побеждает, если уже заполнен (проект
// уже сохранялся через новую форму) — старый читается только как фолбэк. Легаси-ключи, включая
// синонимы camelCase (entryPoint/relatedEntities/resolutionHint) снесённой классики, вычищаются из
// результата, чтобы БД не консервировала их бесконечно — то же обязательство, что и
// stripLegacyStatusAttributes несёт для профильного статуса всех видов.
const QUEST_LEGACY_ATTRIBUTE_KEYS: readonly string[] = [
  'question',
  'conflict',
  'progression',
  'resolutionHint',
  'resolution_hint',
  'role',
  'entryPoint',
  'relatedEntities',
  'status',
];

/**
 * Мигрирует легаси-ключи атрибутов quest (линии истории) на текущие. Чистая функция: не мутирует
 * вход, возвращает новый record. Применяется (а) при СБОРКЕ вики-документа — старые проекты с
 * данными только в legacy-ключах показывают их в новых сегментах; (б) в обоих патчах вики
 * (buildEntityAttributePatch/buildEntityLeadPatch) для quest — первое же сохранение закрепляет
 * миграцию в БД и убирает легаси-ключи, как раньше делала классика при каждом createStorylineAttributes.
 */
export function migrateStoryQuestLegacyAttributes(
  attributes: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const migrated: Record<string, unknown> = { ...attributes };

  migrateAttributeKey(migrated, 'dramatic_question', 'question');
  migrateAttributeKey(migrated, 'engine', 'conflict');
  migrateAttributeKey(migrated, 'engine', 'role');
  migrateAttributeKey(migrated, 'beats', 'progression');
  migrateAttributeKey(migrated, 'entry_point', 'entryPoint');
  migrateAttributeKey(migrated, 'related_entities', 'relatedEntities');
  migrateAttributeKey(migrated, 'resolution_options', 'resolution_hint');
  migrateAttributeKey(migrated, 'resolution_options', 'resolutionHint');
  migrateAttributeKey(migrated, 'state', 'status');

  for (const legacyKey of QUEST_LEGACY_ATTRIBUTE_KEYS) {
    delete migrated[legacyKey];
  }

  return migrated;
}

/** Переносит значение легаси-ключа под новый ключ, если новый ещё не заполнен. Не мутирует чужие
 * непустые значения — новая форма всегда побеждает над легаси-фолбэком. */
function migrateAttributeKey(
  attributes: Record<string, unknown>,
  targetKey: string,
  legacyKey: string,
): void {
  if (!isFilledAttributeValue(attributes[targetKey]) && isFilledAttributeValue(attributes[legacyKey])) {
    attributes[targetKey] = attributes[legacyKey];
  }
}

function isFilledAttributeValue(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  if (Array.isArray(value)) {
    return value.length > 0;
  }

  return typeof value === 'number' || typeof value === 'boolean';
}

/**
 * Строит патч для `storyCodex:updateEntity` при инлайн-сохранении одного сегмента вики.
 * Канал НА СЕРВЕРЕ затирает `attributes`/`attributeVisibility` целиком (нет per-key merge), поэтому
 * патч ОБЯЗАН нести полный клон текущего состояния сущности плюс одно изменённое поле — иначе
 * сохранение одного атрибута молча стирает все остальные. Никакой нормализации чужих ключей: числа,
 * массивы и прочие атрибуты уходят как лежали в `entity.attributes`, кроме quest — там клон строится
 * от МИГРИРОВАННЫХ attributes (см. migrateStoryQuestLegacyAttributes), поэтому первое сохранение
 * любого сегмента quest закрепляет миграцию в БД.
 */
export function buildEntityAttributePatch(input: {
  readonly entity: CharacterEntity;
  readonly fieldKey: string;
  /**
   * Переименование ключа атрибута (сироты из «Прочего»): значение и видимость переезжают под новый
   * ключ, старый удаляется. Ключ, совпавший с полем профиля вида, «легализует» значение — оно
   * становится обычным полем и начинает попадать в контекст хода. Занятый непустой ключ — ошибка
   * (значение чужого атрибута не затирается молча).
   */
  readonly renameToKey?: string;
  readonly value: string;
  readonly visibility: StoryAttributeVisibility;
}): {
  readonly attributes: Record<string, unknown>;
  readonly attributeVisibility: Record<string, StoryAttributeVisibility>;
} {
  const { entity, fieldKey, value, visibility } = input;

  const baseAttributes = toRecord(entity.attributes);
  const attributes: Record<string, unknown> =
    entity.kindId === 'quest'
      ? migrateStoryQuestLegacyAttributes(baseAttributes)
      : { ...baseAttributes };
  const attributeVisibility: Record<string, StoryAttributeVisibility> = {
    ...normalizeAttributeVisibilityRecord(entity.attributeVisibility),
  };
  const targetKey = input.renameToKey === undefined ? fieldKey : input.renameToKey.trim();

  if (targetKey !== fieldKey) {
    if (!/^[a-z][a-z0-9_]*$/u.test(targetKey)) {
      throw new Error('Ключ: латинские строчные буквы, цифры и подчёркивание, начиная с буквы.');
    }

    if (isFilledAttributeValue(attributes[targetKey])) {
      throw new Error(`Ключ «${targetKey}» уже занят заполненным атрибутом.`);
    }

    delete attributes[fieldKey];
    delete attributeVisibility[fieldKey];
  }

  attributes[targetKey] = value.trim();
  stripLegacyStatusAttributes(attributes, entity.kindId);
  // Видимость фиксируется явно и при переименовании: приватная сирота, легализованная в публичное
  // по дефолту поле, не должна молча стать публичной — приватность переезжает вместе со значением.
  attributeVisibility[targetKey] = visibility;

  return { attributes, attributeVisibility };
}

/**
 * Патч удаления одного атрибута (кнопка «Удалить» у сироты в «Прочем»): та же готча полного клона,
 * что и у buildEntityAttributePatch — сервер затирает attributes/attributeVisibility целиком.
 */
export function buildEntityAttributeDeletePatch(input: {
  readonly entity: CharacterEntity;
  readonly fieldKey: string;
}): {
  readonly attributes: Record<string, unknown>;
  readonly attributeVisibility: Record<string, StoryAttributeVisibility>;
} {
  const { entity, fieldKey } = input;

  const baseAttributes = toRecord(entity.attributes);
  const attributes: Record<string, unknown> =
    entity.kindId === 'quest'
      ? migrateStoryQuestLegacyAttributes(baseAttributes)
      : { ...baseAttributes };
  delete attributes[fieldKey];
  stripLegacyStatusAttributes(attributes, entity.kindId);

  const attributeVisibility: Record<string, StoryAttributeVisibility> = {
    ...normalizeAttributeVisibilityRecord(entity.attributeVisibility),
  };
  delete attributeVisibility[fieldKey];

  return { attributes, attributeVisibility };
}

export type StoryEntityWikiLeadEditInput = {
  readonly age: string;
  readonly gender: string;
  readonly importance: string;
  readonly name: string;
  readonly summary: string;
};

/**
 * Строит патч для `storyCodex:updateEntity` при сохранении инлайн-редактора шапки (лида) вики.
 * Та же готча полного клона attributes, что и у buildEntityAttributePatch (сервер затирает
 * attributes целиком) — плюс системные лид-поля (name/age/gender/importance для character; только
 * name для location/faction/rule/quest, как в классической форме). importance пишется ЧИСЛОМ с
 * clamp 0..5 (normalizeImportanceNumber — та же функция, что классический createCharacterAttributes
 * использовал через normalizeImportanceInput): пустая строка важности не должна тихо стать NaN,
 * а должна стать 0, как и раньше. Для quest клон строится от МИГРИРОВАННЫХ attributes — та же
 * готча, что и у buildEntityAttributePatch (см. migrateStoryQuestLegacyAttributes).
 */
export function buildEntityLeadPatch(input: {
  readonly entity: CharacterEntity;
  readonly kindId: string;
  readonly lead: StoryEntityWikiLeadEditInput;
}): {
  readonly attributes: Record<string, unknown>;
  readonly summary: string;
} {
  const { entity, kindId, lead } = input;

  const baseAttributes = toRecord(entity.attributes);
  const attributes: Record<string, unknown> =
    kindId === 'quest' ? migrateStoryQuestLegacyAttributes(baseAttributes) : { ...baseAttributes };
  attributes.name = lead.name.trim();

  if (kindId === 'character') {
    attributes.age = lead.age.trim();
    attributes.gender = lead.gender.trim();
    attributes.importance = normalizeImportanceNumber(lead.importance);
  }

  stripLegacyStatusAttributes(attributes, kindId);

  return {
    attributes,
    summary: lead.summary.trim(),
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
  readonly status?: string | undefined;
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

    // Экран вики грузит listEntities с includeArchived (архивные метки нужны связям/перспективам),
    // но TOC — навигация по ЖИВОМУ кодексу: архивная сущность в оглавлении выглядит как
    // несработавшая архивация.
    if (entity.status !== undefined && entity.status !== 'active') {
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
