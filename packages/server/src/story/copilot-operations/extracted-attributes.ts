import type { StoryAttributeVisibility } from '@shared/story-codex';

/**
 * Политика атрибутов, которые ИЗВЛЕКАЕТ локальная модель (draft.extract, entity.create):
 *
 * 1) Алиас-маппинг ключей: модель пишет вольные ключи (goal, traits, clothes…) — перекладываем
 *    значение в реально существующее поле профиля вида (goals, personality, clothing), чтобы оно
 *    попало в промпты хода и в нормальную секцию вики, а не в приватную сироту «Прочего».
 *    Несовпавший ключ НЕ выбрасывается — остаётся как есть (сирота видима и легализуема на вики).
 * 2) Видимость: всё извлечённое помечается private per-attribute override'ом (решение автора
 *    2026-07-05): атрибут доступен своей сущности (холдеру), остальные узнают через фантомов.
 *    Карту кладёт сама операция в payload (attributeVisibility), apply пробрасывает в
 *    storyCodex:createEntity ПОВЕРХ default_visibility полей.
 */

// Перекладка в name запрещена: name пишется верхнеуровневым create.name при apply
// (attributes.name затирается — см. applyEntityCreateProposal), значение потерялось бы молча.
const REMAP_TARGET_BLOCKLIST: ReadonlySet<string> = new Set(['name']);

// Частые вольные LLM-ключи → канонические сидовые (сверяется ПОСЛЕ нормализации). Перекладка
// срабатывает только если целевое поле реально есть у вида в проекте (fieldKeys) — словарь один
// на все виды, фильтр по виду даёт сам набор полей.
const STORY_ATTRIBUTE_KEY_ALIASES: Readonly<Record<string, string>> = {
  // цели/мотивация
  goal: 'goals',
  motivation: 'goals',
  motivations: 'goals',
  desire: 'goals',
  desires: 'goals',
  цель: 'goals',
  цели: 'goals',
  // страхи
  fear: 'fears',
  страх: 'fears',
  страхи: 'fears',
  // характер
  trait: 'personality',
  traits: 'personality',
  temperament: 'personality',
  характер: 'personality',
  // внешность
  look: 'appearance',
  looks: 'appearance',
  physical_appearance: 'appearance',
  внешность: 'appearance',
  // одежда
  clothes: 'clothing',
  outfit: 'clothing',
  attire: 'clothing',
  одежда: 'clothing',
  // манеры/привычки
  habit: 'manners',
  habits: 'manners',
  behavior: 'manners',
  behaviour: 'manners',
  манеры: 'manners',
  // роль и базовые
  role_in_story: 'role',
  роль: 'role',
  возраст: 'age',
  пол: 'gender',
  // связи
  relation: 'relations_summary',
  relations: 'relations_summary',
  relationship: 'relations_summary',
  relationships: 'relations_summary',
  связи: 'relations_summary',
  // заметки
  note: 'extras',
  notes: 'extras',
  misc: 'extras',
  other: 'extras',
  заметки: 'extras',
  // описание (служебный ключ, у entity-create разрешён наравне с полями)
  desc: 'description',
  about: 'description',
  описание: 'description',
  // item-поля (сиды 0042: type/purpose/material/properties/owner)
  item_type: 'type',
  kind: 'type',
  тип: 'type',
  usage: 'purpose',
  use: 'purpose',
  назначение: 'purpose',
  материал: 'material',
  владелец: 'owner',
  свойства: 'properties',
};

export function normalizeStoryAttributeKey(key: string): string {
  return key
    .trim()
    .toLocaleLowerCase('ru')
    .replace(/[\s-]+/gu, '_')
    .replace(/_{2,}/gu, '_');
}

function resolveRemapTarget(key: string, fieldKeys: ReadonlySet<string>): string {
  if (fieldKeys.has(key)) {
    return key;
  }

  const normalized = normalizeStoryAttributeKey(key);
  const candidates = [
    normalized,
    STORY_ATTRIBUTE_KEY_ALIASES[normalized],
    `${normalized}s`,
    normalized.endsWith('s') ? normalized.slice(0, -1) : undefined,
  ];

  for (const candidate of candidates) {
    if (candidate !== undefined && !REMAP_TARGET_BLOCKLIST.has(candidate) && fieldKeys.has(candidate)) {
      return candidate;
    }
  }

  return key;
}

export function remapStoryExtractedAttributeKeys(input: {
  readonly attributes: Readonly<Record<string, string>>;
  readonly fieldKeys: ReadonlySet<string>;
}): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [key, value] of Object.entries(input.attributes)) {
    const target = resolveRemapTarget(key, input.fieldKeys);
    const existing = result[target];

    if (existing === undefined) {
      result[target] = value;
      continue;
    }

    // Коллизия (модель прислала и goal, и goals): мерж через «; » — данные дороже чистоты.
    result[target] = [existing, value]
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .join('; ');
  }

  return result;
}

export function buildStoryExtractedAttributeVisibility(
  attributes: Readonly<Record<string, string>>,
): Record<string, StoryAttributeVisibility> {
  return Object.fromEntries(Object.keys(attributes).map((key) => [key, 'private' as const]));
}
