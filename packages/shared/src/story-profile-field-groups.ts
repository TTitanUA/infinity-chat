import { z } from 'zod';
import { storyEntityKindIdSchema } from './story-codex';

/**
 * Категории (группы) полей профиля для вики-страницы кодекса — теперь ДАННЫЕ, а не хардкодный
 * словарь. Правда о категориях конкретного проекта живёт в таблице `story_profile_field_groups`
 * (per-project + kind справочник, миграция 0038); поле профиля продолжает ссылаться на группу по
 * `field.settings.group` (произвольная строка — key группы из справочника, без валидации по
 * словарю). Поле с отсутствующим/неизвестным ключом группы падает в виртуальную секцию «Прочее»
 * (сборка секций — забота вызывающей стороны, `story-entity-wiki-model.ts`).
 *
 * Единственное, что остаётся «хардкодом» в этом файле — ДЕФОЛТ-СИДЫ (STORY_DEFAULT_FIELD_GROUP_SEEDS):
 * источник для (а) серверных сидов справочника нового Story-проекта (projects-service.createStory) и
 * (б) опций категории в library-редакторе (глобальная библиотека атрибутов не имеет `projectId`,
 * поэтому не может читать справочник проекта). А также DEFAULT_*_FIELD_GROUP_BY_KEY (5 словарей) —
 * маппинг СИСТЕМНЫХ ключей полей на группу, который используют серверные сиды полей
 * (`story-profile-field-seeds-*.ts`) при простановке `settings.group` сидовым системным полям.
 */

export const storyProfileFieldGroupDtoSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    projectId: z.string().trim().min(1).max(160),
    kindId: storyEntityKindIdSchema,
    key: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z][a-z0-9_]*$/u),
    label: z.string().trim().min(1).max(160),
    sortOrder: z.number().int().min(0).max(100000),
    // Миграция 0039: дефолтные сидовые категории — переименование/удаление запрещены (пересортировка
    // разрешена всем, включая системные — порядок это свойство списка, а не категории).
    isSystem: z.boolean(),
    createdAt: z.string().trim().min(1),
    updatedAt: z.string().trim().min(1),
  })
  .strict();

export const createStoryProfileFieldGroupInputSchema = z
  .object({
    projectId: z.string().trim().min(1).max(160),
    kindId: storyEntityKindIdSchema,
    label: z.string().trim().min(1).max(80),
  })
  .strict();

export const listStoryProfileFieldGroupsInputSchema = z
  .object({
    projectId: z.string().trim().min(1).max(160),
    kindId: storyEntityKindIdSchema.optional(),
  })
  .strict();

/** Переименование категории (rename) — только label; запрещено для системных категорий (сервис). */
export const renameStoryProfileFieldGroupInputSchema = z
  .object({
    projectId: z.string().trim().min(1).max(160),
    groupId: z.string().trim().min(1).max(160),
    label: z.string().trim().min(1).max(80),
  })
  .strict();

/** Удаление категории — поля с этой категорией транзакционно переезжают в «Прочее» (сервис). */
export const deleteStoryProfileFieldGroupInputSchema = z
  .object({
    projectId: z.string().trim().min(1).max(160),
    groupId: z.string().trim().min(1).max(160),
  })
  .strict();

/** Пересортировка категорий вида — разрешена всем категориям (в т.ч. системным). Множество
 * orderedGroupIds должно совпадать с множеством id категорий вида (проверяет сервис). */
export const reorderStoryProfileFieldGroupsInputSchema = z
  .object({
    projectId: z.string().trim().min(1).max(160),
    kindId: storyEntityKindIdSchema,
    orderedGroupIds: z.array(z.string().trim().min(1).max(160)).min(1).max(100),
  })
  .strict();

export type StoryProfileFieldGroupDto = z.output<typeof storyProfileFieldGroupDtoSchema>;
export type CreateStoryProfileFieldGroupInput = z.output<
  typeof createStoryProfileFieldGroupInputSchema
>;
export type ListStoryProfileFieldGroupsInput = z.output<
  typeof listStoryProfileFieldGroupsInputSchema
>;
export type RenameStoryProfileFieldGroupInput = z.output<
  typeof renameStoryProfileFieldGroupInputSchema
>;
export type DeleteStoryProfileFieldGroupInput = z.output<
  typeof deleteStoryProfileFieldGroupInputSchema
>;
export type ReorderStoryProfileFieldGroupsInput = z.output<
  typeof reorderStoryProfileFieldGroupsInputSchema
>;

/** Дефолт-сид одной категории: те же key/label/sortOrder, что вставляет миграция 0038. */
export type StoryProfileFieldGroupSeed = {
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
};

/**
 * Дефолтные категории per-kind — РОВНО те же key/label/sortOrder, что бэкфилл №1 в миграции 0038
 * вставляет существующим проектам. Единственный источник для (а) серверных сидов справочника нового
 * Story-проекта и (б) опций категории в library-редакторе (глобальная библиотека без `projectId`).
 */
export const STORY_DEFAULT_FIELD_GROUP_SEEDS: Readonly<
  Record<
    | 'character'
    | 'location'
    | 'faction'
    | 'item'
    | 'rule'
    | 'quest'
    | 'species'
    | 'magic-system',
    readonly StoryProfileFieldGroupSeed[]
  >
> = {
  character: [
    { key: 'appearance', label: 'Облик', sortOrder: 10 },
    { key: 'inner', label: 'Внутренний мир', sortOrder: 20 },
    { key: 'social', label: 'Связи и социальное', sortOrder: 30 },
    { key: 'notes', label: 'Заметки', sortOrder: 40 },
  ],
  item: [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'traits', label: 'Свойства', sortOrder: 20 },
    { key: 'story', label: 'Роль в истории', sortOrder: 30 },
    { key: 'notes', label: 'Заметки', sortOrder: 40 },
  ],
  location: [
    { key: 'appearance', label: 'Образ', sortOrder: 10 },
    { key: 'structure', label: 'Устройство', sortOrder: 20 },
    { key: 'life', label: 'Жизнь и связи', sortOrder: 30 },
    { key: 'notes', label: 'Правила и заметки', sortOrder: 40 },
  ],
  faction: [
    { key: 'essence', label: 'Суть', sortOrder: 10 },
    { key: 'people', label: 'Люди и связи', sortOrder: 20 },
    { key: 'dynamics', label: 'Динамика', sortOrder: 30 },
    { key: 'notes', label: 'Заметки', sortOrder: 40 },
  ],
  rule: [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'bounds', label: 'Границы и следствия', sortOrder: 20 },
    { key: 'notes', label: 'Заметки', sortOrder: 30 },
  ],
  quest: [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'development', label: 'Развитие', sortOrder: 20 },
    { key: 'notes', label: 'Связи и заметки', sortOrder: 30 },
  ],
  species: [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'traits', label: 'Черты', sortOrder: 20 },
    { key: 'notes', label: 'Заметки', sortOrder: 30 },
  ],
  'magic-system': [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'rules', label: 'Правила', sortOrder: 20 },
    { key: 'notes', label: 'Заметки', sortOrder: 30 },
  ],
};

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

/** Ключи полей предмета (item), покрытые дефолтным маппингом группы. */
export type DefaultItemFieldGroupKey =
  | 'type'
  | 'description'
  | 'purpose'
  | 'properties'
  | 'material'
  | 'owner'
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

/** Ключи полей вида существ (species), покрытые дефолтным маппингом группы. */
export type DefaultSpeciesFieldGroupKey =
  | 'description'
  | 'appearance'
  | 'abilities'
  | 'society'
  | 'notes';

/** Ключи полей магической системы (magic-system), покрытые дефолтным маппингом группы. */
export type DefaultMagicSystemFieldGroupKey =
  | 'description'
  | 'source'
  | 'rules'
  | 'limits'
  | 'cost'
  | 'notes';

/**
 * Дефолтный маппинг СИСТЕМНЫХ ключей полей персонажа (slice-of-life набор) на группы вики. Не
 * покрывает `label`/`name`/`age`/`gender` — эти системные поля уходят в лид документа (шапка вики),
 * а не в секции, поэтому в группировке не участвуют.
 *
 * Типизирован конкретным union ключей (а не `Record<string, ...>`), чтобы обращение по известному
 * литералу (как в сидах, `.appearance`) не тянуло за собой `| undefined` из `noUncheckedIndexedAccess`.
 */
export const DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultCharacterFieldGroupKey, string>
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
  Record<DefaultLocationFieldGroupKey, string>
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
  Record<DefaultFactionFieldGroupKey, string>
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

/** Дефолтный маппинг СИСТЕМНЫХ ключей полей предмета (item) на группы вики. */
export const DEFAULT_ITEM_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultItemFieldGroupKey, string>
> = {
  type: 'core',
  description: 'core',
  purpose: 'core',
  properties: 'traits',
  material: 'traits',
  owner: 'story',
  extras: 'notes',
};

/** Дефолтный маппинг полей факта канона (rule) на группы вики. */
export const DEFAULT_RULE_FIELD_GROUP_BY_KEY: Readonly<Record<DefaultRuleFieldGroupKey, string>> = {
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
export const DEFAULT_QUEST_FIELD_GROUP_BY_KEY: Readonly<Record<DefaultQuestFieldGroupKey, string>> = {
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

/** Дефолтный маппинг полей вида существ (species) на группы вики. */
export const DEFAULT_SPECIES_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultSpeciesFieldGroupKey, string>
> = {
  description: 'core',
  appearance: 'traits',
  abilities: 'traits',
  society: 'traits',
  notes: 'notes',
};

/** Дефолтный маппинг полей магической системы (magic-system) на группы вики. */
export const DEFAULT_MAGIC_SYSTEM_FIELD_GROUP_BY_KEY: Readonly<
  Record<DefaultMagicSystemFieldGroupKey, string>
> = {
  description: 'core',
  source: 'core',
  rules: 'rules',
  limits: 'rules',
  cost: 'rules',
  notes: 'notes',
};

/**
 * Читает `settings.group` поля профиля как есть — непустая строка или `null`, БЕЗ валидации по
 * какому-либо словарю (словари групп сброшены; ключ группы теперь произвольная строка из данных).
 * Вызывающая сторона (сборка секций вики) сама решает, что делать с `null`/неизвестным ключом
 * (виртуальная секция «Прочее»).
 */
export function getStoryProfileFieldGroupKey(settings: unknown): string | null {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return null;
  }

  const candidate = (settings as Record<string, unknown>).group;

  return typeof candidate === 'string' && candidate.length > 0 ? candidate : null;
}
