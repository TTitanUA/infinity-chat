import type { StoryAttributeVisibility } from './story-codex';

/**
 * Атрибуты-сироты: ключи `entity.attributes`, у которых нет поля профиля своего вида. Источник —
 * извлечение соавтором (draft.extract пишет вольные LLM-ключи) и любые будущие операции. Единая
 * логика для вики (секция «Прочее») и рантайма хода (контекст профилей): оба потребителя обязаны
 * видеть один и тот же набор сирот, иначе автор видит одно, а игра — другое.
 *
 * Видимость сироты по умолчанию — private (privacy-by-default, решение 2026-07-05): значение видит
 * только сам холдер (и всеведущие нарратор/писатель), остальные узнают его по сюжету через фантомов,
 * как с обычными приватными атрибутами. Достигается вызовом resolveAttributeVisibility БЕЗ
 * defaultVisibility (синтетическое поле → фолбэк private); явный override из
 * attribute_visibility_json уважается — автор может опубликовать сироту с вики.
 */
export const STORY_ORPHAN_ATTRIBUTE_DEFAULT_VISIBILITY: StoryAttributeVisibility = 'private';

// Лид-ключи (шапка вики: имя/возраст/пол/важность) и легаси-ключи снесённой статусной модели —
// не сироты: лид уже показан в шапке, легаси вычищается патчами вики при каждом сохранении
// (см. stripLegacyStatusAttributes в story-entity-wiki-model.ts) и показывать его как редактируемую
// сироту значило бы сохранять мусор. `status` — омоним: у rule это живое поле «Статус факта»
// (сид canon), у остальных видов — легаси; поле rule попадает в fieldKeys и сиротой не считается,
// поэтому безусловный блоклист безопасен и для rule.
const ORPHAN_EXCLUDED_KEYS: ReadonlySet<string> = new Set([
  'name',
  'age',
  'gender',
  'importance',
  'profileStatus',
  'status',
]);

/**
 * Ключи атрибутов-сирот сущности: заполненное значение, нет поля профиля вида, не лид/легаси.
 * Порядок — алфавитный (стабильный рендер и в вики, и в промпте).
 */
export function collectStoryOrphanAttributeKeys(input: {
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly fieldKeys: ReadonlySet<string>;
}): string[] {
  return Object.entries(input.attributes)
    .filter(([key, value]) => {
      if (ORPHAN_EXCLUDED_KEYS.has(key) || input.fieldKeys.has(key)) {
        return false;
      }

      return isFilledOrphanAttributeValue(value);
    })
    .map(([key]) => key)
    .sort((left, right) => left.localeCompare(right));
}

function isFilledOrphanAttributeValue(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  if (Array.isArray(value)) {
    return value.length > 0;
  }

  return typeof value === 'number' || typeof value === 'boolean';
}

/** Значение сироты одной строкой: строка/число/булево как есть, массив примитивов через «; ». */
export function formatStoryOrphanAttributeValue(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item).trim()
          : '',
      )
      .filter((item) => item.length > 0)
      .join('; ');
  }

  return '';
}
