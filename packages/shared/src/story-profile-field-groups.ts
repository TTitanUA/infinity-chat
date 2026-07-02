/**
 * Группировка полей профиля персонажа для вики-страницы кодекса (Ф3b). Понятия «группа» нет в
 * серверной модели поля (`storyCodex:listProfileFields` несёт только key/label/settings/sortOrder) —
 * это чисто клиентская классификация для читабельного документа: секции вики собираются из полей,
 * сгруппированных по смыслу, а не единым плоским списком из 24 textarea.
 *
 * Группа хранится в `field.settings.group` (JSONB, пишет редактор поля). Для системных сидов и
 * старых проектов без явного `settings.group` есть DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY — единая
 * правда, которую используют и серверные сиды (`story-profile-field-seeds-character.ts`), и
 * клиентский резолвер `resolveStoryProfileFieldGroup`. Это то, что делает вики работоспособной на
 * проектах без миграции: явный `settings.group` побеждает, иначе фолбэк по ключу, иначе `notes`.
 */

export type StoryProfileFieldGroupKey = 'appearance' | 'inner' | 'social' | 'notes';

export type StoryProfileFieldGroupDefinition = {
  readonly key: StoryProfileFieldGroupKey;
  readonly label: string;
  readonly order: number;
};

export const STORY_CHARACTER_FIELD_GROUPS: readonly StoryProfileFieldGroupDefinition[] = [
  { key: 'appearance', label: 'Облик', order: 10 },
  { key: 'inner', label: 'Внутренний мир', order: 20 },
  { key: 'social', label: 'Связи и социальное', order: 30 },
  { key: 'notes', label: 'Заметки', order: 40 },
];

const STORY_PROFILE_FIELD_GROUP_KEYS: ReadonlySet<string> = new Set(
  STORY_CHARACTER_FIELD_GROUPS.map((group) => group.key),
);

/** Ключи slice-of-life полей персонажа, покрытые дефолтным маппингом группы. */
export type DefaultCharacterFieldGroupKey =
  | 'appearance'
  | 'clothing'
  | 'personality'
  | 'manners'
  | 'goals'
  | 'fears'
  | 'role'
  | 'relations_summary'
  | 'extras';

/**
 * Дефолтный маппинг СИСТЕМНЫХ ключей полей персонажа (slice-of-life набор) на группы вики. Не
 * покрывает `label`/`name`/`age`/`gender` — эти системные поля уходят в лид документа (шапка вики),
 * а не в секции, поэтому в группировке не участвуют.
 *
 * Типизирован конкретным union ключей (а не `Record<string, ...>`), чтобы обращение по известному
 * литералу (как в сидах, `.appearance`) не тянуло за собой `| undefined` из `noUncheckedIndexedAccess`
 * — при этом резолвер ниже всё равно безопасно принимает произвольную строку через generic lookup.
 */
export const DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultCharacterFieldGroupKey, StoryProfileFieldGroupKey>
> = {
  appearance: 'appearance',
  clothing: 'appearance',
  personality: 'inner',
  manners: 'inner',
  goals: 'inner',
  fears: 'inner',
  role: 'social',
  relations_summary: 'social',
  extras: 'notes',
};

/** Поле как его видит резолвер группы: ключ + непрозрачный `settings` (JSON поля профиля). */
export type StoryProfileFieldGroupSource = {
  readonly key: string;
  readonly settings?: unknown;
};

/**
 * Резолвит группу поля персонажа: явный `settings.group` (если это валидный ключ группы) →
 * дефолтный маппинг по ключу → `notes`. Чистая функция, не знает о sortOrder/сортировке — это
 * забота вызывающей стороны (модель сборки вики-документа).
 */
export function resolveStoryProfileFieldGroup(
  field: StoryProfileFieldGroupSource,
): StoryProfileFieldGroupKey {
  const settingsGroup = getSettingsGroup(field.settings);

  if (settingsGroup !== null) {
    return settingsGroup;
  }

  return isDefaultCharacterFieldGroupKey(field.key)
    ? DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY[field.key]
    : 'notes';
}

function isDefaultCharacterFieldGroupKey(key: string): key is DefaultCharacterFieldGroupKey {
  return Object.hasOwn(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY, key);
}

function getSettingsGroup(settings: unknown): StoryProfileFieldGroupKey | null {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return null;
  }

  const candidate = (settings as Record<string, unknown>).group;

  return typeof candidate === 'string' && STORY_PROFILE_FIELD_GROUP_KEYS.has(candidate)
    ? (candidate as StoryProfileFieldGroupKey)
    : null;
}
