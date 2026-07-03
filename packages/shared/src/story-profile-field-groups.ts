/**
 * Группировка полей профиля для вики-страницы кодекса (Ф3b character; Ф3c location/faction; Ф3d
 * rule/quest).
 * Понятия «группа» нет в серверной модели поля (`storyCodex:listProfileFields` несёт только
 * key/label/settings/sortOrder) — это чисто клиентская классификация для читабельного документа:
 * секции вики собираются из полей, сгруппированных по смыслу, а не единым плоским списком textarea.
 *
 * Группы теперь per-kind: у character/location/faction/rule/quest свой словарь секций (разный набор
 * ключей, разные русские подписи) — общего "универсального" словаря групп нет, т.к. смысл секций
 * разный для персонажа ("Облик"/"Внутренний мир"), локации ("Устройство"/"Жизнь и связи") и факта
 * канона ("Суть"/"Границы и следствия").
 *
 * Группа хранится в `field.settings.group` (JSONB, пишет редактор поля). Для системных сидов и
 * старых проектов без явного `settings.group` есть DEFAULT_<KIND>_FIELD_GROUP_BY_KEY — единая
 * правда, которую используют и серверные сиды (`story-profile-field-seeds-*.ts`), и клиентский
 * резолвер `resolveStoryProfileFieldGroup`. Это то, что делает вики работоспособной на проектах без
 * миграции: явный `settings.group` побеждает, иначе фолбэк по ключу для данного вида, иначе `notes`.
 */

export type StoryProfileFieldGroupKey =
  | 'appearance'
  | 'inner'
  | 'social'
  | 'notes'
  | 'structure'
  | 'life'
  | 'essence'
  | 'people'
  | 'dynamics'
  | 'core'
  | 'bounds'
  | 'development';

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

export const STORY_LOCATION_FIELD_GROUPS: readonly StoryProfileFieldGroupDefinition[] = [
  { key: 'appearance', label: 'Образ', order: 10 },
  { key: 'structure', label: 'Устройство', order: 20 },
  { key: 'life', label: 'Жизнь и связи', order: 30 },
  { key: 'notes', label: 'Правила и заметки', order: 40 },
];

export const STORY_FACTION_FIELD_GROUPS: readonly StoryProfileFieldGroupDefinition[] = [
  { key: 'essence', label: 'Суть', order: 10 },
  { key: 'people', label: 'Люди и связи', order: 20 },
  { key: 'dynamics', label: 'Динамика', order: 30 },
  { key: 'notes', label: 'Заметки', order: 40 },
];

export const STORY_RULE_FIELD_GROUPS: readonly StoryProfileFieldGroupDefinition[] = [
  { key: 'core', label: 'Суть', order: 10 },
  { key: 'bounds', label: 'Границы и следствия', order: 20 },
  { key: 'notes', label: 'Заметки', order: 30 },
];

export const STORY_QUEST_FIELD_GROUPS: readonly StoryProfileFieldGroupDefinition[] = [
  { key: 'core', label: 'Суть', order: 10 },
  { key: 'development', label: 'Развитие', order: 20 },
  { key: 'notes', label: 'Связи и заметки', order: 30 },
];

// Фолбэк-словарь для видов без собственной группировки (item/species/magic-system — вики для них
// не строится, но getStoryProfileFieldGroups обязан вернуть что-то непустое, чтобы модель документа
// не падала, если её случайно вызовут на будущем виде).
const FALLBACK_FIELD_GROUPS: readonly StoryProfileFieldGroupDefinition[] = [
  { key: 'notes', label: 'Профиль', order: 10 },
];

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

/** Ключи slice-of-life полей локации, покрытые дефолтным маппингом группы. */
export type DefaultLocationFieldGroupKey =
  | 'type'
  | 'visual'
  | 'atmosphere'
  | 'function'
  | 'geography'
  | 'landmarks'
  | 'access'
  | 'inhabitants'
  | 'secrets'
  | 'rules'
  | 'relations_summary'
  | 'extras';

/** Ключи slice-of-life полей группы (faction), покрытые дефолтным маппингом группы. */
export type DefaultFactionFieldGroupKey =
  | 'type'
  | 'members_summary'
  | 'role'
  | 'dynamics'
  | 'rules'
  | 'conflicts'
  | 'relations_summary'
  | 'extras';

/** Ключи полей факта канона (rule), покрытые дефолтным маппингом группы. */
export type DefaultRuleFieldGroupKey =
  | 'fact'
  | 'status'
  | 'scope'
  | 'source'
  | 'evidence'
  | 'implications'
  | 'contradictions'
  | 'extras';

/** Ключи полей линии истории (quest), покрытые дефолтным маппингом группы. */
export type DefaultQuestFieldGroupKey =
  | 'dramatic_question'
  | 'engine'
  | 'stakes'
  | 'state'
  | 'entry_point'
  | 'beats'
  | 'resolution_options'
  | 'related_entities'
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

/** Дефолтный маппинг СИСТЕМНЫХ ключей полей локации (slice-of-life набор) на группы вики. */
export const DEFAULT_LOCATION_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultLocationFieldGroupKey, StoryProfileFieldGroupKey>
> = {
  visual: 'appearance',
  atmosphere: 'appearance',
  type: 'structure',
  function: 'structure',
  geography: 'structure',
  landmarks: 'structure',
  access: 'structure',
  inhabitants: 'life',
  relations_summary: 'life',
  secrets: 'notes',
  rules: 'notes',
  extras: 'notes',
};

/** Дефолтный маппинг СИСТЕМНЫХ ключей полей группы (faction, slice-of-life набор) на группы вики. */
export const DEFAULT_FACTION_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultFactionFieldGroupKey, StoryProfileFieldGroupKey>
> = {
  type: 'essence',
  role: 'essence',
  members_summary: 'people',
  relations_summary: 'people',
  dynamics: 'dynamics',
  conflicts: 'dynamics',
  rules: 'dynamics',
  extras: 'notes',
};

/** Дефолтный маппинг полей факта канона (rule) на группы вики. */
export const DEFAULT_RULE_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultRuleFieldGroupKey, StoryProfileFieldGroupKey>
> = {
  fact: 'core',
  status: 'core',
  scope: 'bounds',
  source: 'bounds',
  evidence: 'bounds',
  implications: 'bounds',
  contradictions: 'bounds',
  extras: 'notes',
};

/** Дефолтный маппинг полей линии истории (quest) на группы вики. */
export const DEFAULT_QUEST_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultQuestFieldGroupKey, StoryProfileFieldGroupKey>
> = {
  dramatic_question: 'core',
  engine: 'core',
  stakes: 'core',
  state: 'core',
  entry_point: 'development',
  beats: 'development',
  resolution_options: 'development',
  related_entities: 'notes',
  extras: 'notes',
};

/**
 * Словарь секций вики для вида сущности. character/location/faction/rule/quest несут собственную
 * группировку; любой другой вид (item/species/magic-system — вики для них не строится) получает
 * фолбэк с одной секцией, чтобы модель документа не падала при случайном вызове на будущем виде.
 */
export function getStoryProfileFieldGroups(
  kindId: string,
): readonly StoryProfileFieldGroupDefinition[] {
  if (kindId === 'character') {
    return STORY_CHARACTER_FIELD_GROUPS;
  }

  if (kindId === 'location') {
    return STORY_LOCATION_FIELD_GROUPS;
  }

  if (kindId === 'faction') {
    return STORY_FACTION_FIELD_GROUPS;
  }

  if (kindId === 'rule') {
    return STORY_RULE_FIELD_GROUPS;
  }

  if (kindId === 'quest') {
    return STORY_QUEST_FIELD_GROUPS;
  }

  return FALLBACK_FIELD_GROUPS;
}

/** Поле как его видит резолвер группы: ключ + непрозрачный `settings` (JSON поля профиля). */
export type StoryProfileFieldGroupSource = {
  readonly key: string;
  readonly settings?: unknown;
};

const DEFAULT_FIELD_GROUP_BY_KEY_BY_KIND: Readonly<
  Record<string, Readonly<Record<string, StoryProfileFieldGroupKey>>>
> = {
  character: DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY,
  location: DEFAULT_LOCATION_FIELD_GROUP_BY_KEY,
  faction: DEFAULT_FACTION_FIELD_GROUP_BY_KEY,
  rule: DEFAULT_RULE_FIELD_GROUP_BY_KEY,
  quest: DEFAULT_QUEST_FIELD_GROUP_BY_KEY,
};

/**
 * Резолвит группу поля вида `kindId`: явный `settings.group` (если это валидный ключ ИМЕННО
 * словаря этого вида — ключ чужого вида считается невалидным и падает в фолбэк) → дефолтный
 * маппинг по ключу для этого вида → `notes`. Чистая функция, не знает о sortOrder/сортировке —
 * это забота вызывающей стороны (модель сборки вики-документа).
 */
export function resolveStoryProfileFieldGroup(
  field: StoryProfileFieldGroupSource,
  kindId: string,
): StoryProfileFieldGroupKey {
  const groupKeysForKind = new Set(
    getStoryProfileFieldGroups(kindId).map((group) => group.key),
  );
  const settingsGroup = getSettingsGroup(field.settings, groupKeysForKind);

  if (settingsGroup !== null) {
    return settingsGroup;
  }

  // Object.hasOwn, а не прямой lookup: ключ поля вроде 'constructor' проходит серверный regex
  // ключей и без гарда достал бы функцию из Object.prototype вместо ключа группы.
  const defaultByKey = DEFAULT_FIELD_GROUP_BY_KEY_BY_KIND[kindId];
  const fallback =
    defaultByKey !== undefined && Object.hasOwn(defaultByKey, field.key)
      ? defaultByKey[field.key]
      : undefined;

  return fallback ?? 'notes';
}

function getSettingsGroup(
  settings: unknown,
  validGroupKeys: ReadonlySet<StoryProfileFieldGroupKey>,
): StoryProfileFieldGroupKey | null {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return null;
  }

  const candidate = (settings as Record<string, unknown>).group;

  return typeof candidate === 'string' &&
    validGroupKeys.has(candidate as StoryProfileFieldGroupKey)
    ? (candidate as StoryProfileFieldGroupKey)
    : null;
}
