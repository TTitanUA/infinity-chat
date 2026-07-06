import type { IpcResponse } from '@shared/ipc';
import { storyEntityKindIdSchema, type StoryEntityKindId } from '@shared/story-codex';
import { getStoryProfileFieldGroupKey } from '@shared/story-profile-field-groups';

export type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];
export type StoryProfileFieldGroup = IpcResponse<'storyCodex:listProfileFieldGroups'>[number];

/** Категория как её видит форма редактора поля — узкий срез DTO справочника: проектного
 * (StoryProfileFieldGroup) ИЛИ глобального библиотечного (StoryAttributeLibraryGroup из
 * story-attribute-library-groups-screen-model.ts) — оба совместимы по форме {key, label}. */
export type ProfileFieldGroupOptionSource = {
  readonly key: string;
  readonly label: string;
};

/** Специальные значения селекта категории: '' = без категории (поле упадёт в вики-секцию «Прочее»),
 * '__new__' = показать инпут «Название категории» и создать её при сабмите формы. */
export const PROFILE_FIELD_GROUP_NONE_VALUE = '';
export const PROFILE_FIELD_GROUP_NEW_VALUE = '__new__';

export type NewProfileFieldSettingsForm = {
  readonly numberMax: string;
  readonly numberMin: string;
  readonly numberStep: string;
  readonly numberUnit: string;
  readonly selectOptionsText: string;
  readonly tagSeparator: string;
};

export type NewProfileFieldForm = {
  readonly defaultVisibility: StoryProfileField['defaultVisibility'];
  readonly description: string;
  readonly fieldType: StoryProfileField['fieldType'];
  readonly genderScope: StoryProfileField['genderScope'];
  // Категория вики-документа (данные, таблица story_profile_field_groups): key существующей
  // категории, PROFILE_FIELD_GROUP_NONE_VALUE ('') = без категории (падает в «Прочее»),
  // PROFILE_FIELD_GROUP_NEW_VALUE ('__new__') = создаётся новая категория из newGroupLabel при
  // сабмите. Не часть settings-подформы ниже: это ортогонально fieldType, а settings-подформа
  // завязана на тип поля.
  readonly group: string;
  readonly includeInContext: boolean;
  readonly isRequired: boolean;
  readonly key: string;
  readonly label: string;
  // Название новой категории — используется только когда group === PROFILE_FIELD_GROUP_NEW_VALUE.
  readonly newGroupLabel: string;
  readonly promptHint: string;
  readonly settings: NewProfileFieldSettingsForm;
  readonly valueFormat: StoryProfileField['valueFormat'];
};

export const fieldTypeOptions = [
  { label: 'Короткий текст', value: 'short_text' },
  { label: 'Список тегов', value: 'tag_list' },
  { label: 'Число', value: 'number' },
  { label: 'Выбор', value: 'select' },
] satisfies readonly { readonly label: string; readonly value: StoryProfileField['fieldType'] }[];

export const valueFormatOptions = [
  { label: 'Свободный текст', value: 'free_text' },
  { label: 'SD visual tags', value: 'sd_visual_tags' },
  { label: 'Compact tags', value: 'compact_tags' },
  { label: 'Диапазон', value: 'range' },
  { label: 'Число', value: 'number' },
  { label: 'Один вариант', value: 'enum_one' },
  { label: 'Несколько вариантов', value: 'enum_many' },
] satisfies readonly {
  readonly label: string;
  readonly value: StoryProfileField['valueFormat'];
}[];

export const genderScopeOptions = [
  { label: 'Все', value: 'all' },
  { label: 'Мужчина', value: 'male' },
  { label: 'Женщина', value: 'female' },
] satisfies readonly {
  readonly label: string;
  readonly value: StoryProfileField['genderScope'];
}[];

export const defaultVisibilityOptions = [
  { label: 'Публичная (видна другим)', value: 'public' },
  { label: 'Приватная (скрыта, пока не раскроют)', value: 'private' },
] satisfies readonly {
  readonly label: string;
  readonly value: StoryProfileField['defaultVisibility'];
}[];

/**
 * Опции селекта «Категория» на экране поля профиля: из ДАННЫХ (справочник категорий проекта для
 * этого kindId, либо дефолт-сиды для library-редактора — вызывающая сторона решает, что передать).
 * Всегда несёт «Без категории» и «+ Новая категория…» — независимо от того, есть ли уже категории.
 */
export function buildFieldGroupOptions(
  groups: readonly ProfileFieldGroupOptionSource[],
): readonly { readonly label: string; readonly value: string }[] {
  return [
    { label: 'Без категории (Прочее)', value: PROFILE_FIELD_GROUP_NONE_VALUE },
    ...groups.map((group) => ({ label: group.label, value: group.key })),
    { label: '+ Новая категория…', value: PROFILE_FIELD_GROUP_NEW_VALUE },
  ];
}

/** Сортировка категорий вида для блока управления на экране полей: по sortOrder, затем по key —
 * тот же порядок сравнения, что и на сервере (compareProfileFieldGroups), нужен для стабильного ↑/↓. */
export function sortProfileFieldGroups(
  groups: readonly StoryProfileFieldGroup[],
): readonly StoryProfileFieldGroup[] {
  return [...groups].sort(
    (left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key),
  );
}

/** Сколько уже загруженных полей вида ссылаются на эту категорию по settings.group === group.key —
 * используется в тексте подтверждения удаления («Поля (N) перейдут в „Прочее“»). */
export function countFieldsInGroup(
  fields: readonly StoryProfileField[],
  groupKey: string,
): number {
  return fields.filter((field) => getStoryProfileFieldGroupKey(field.settings) === groupKey).length;
}

/** Текст подтверждения удаления категории — вынесен в чистую функцию, чтобы не собирать строку
 * прямо в JSX и чтобы это было тестируемо без рендера компонента. */
export function buildDeleteGroupConfirmText(input: {
  readonly label: string;
  readonly fieldCount: number;
}): string {
  return `Удалить категорию «${input.label}»? Поля (${input.fieldCount}) перейдут в «Прочее».`;
}

const kindLabels: Record<StoryEntityKindId, string> = {
  character: 'Персонажи',
  faction: 'Группы',
  item: 'Предметы',
  location: 'Локации',
  'magic-system': 'Магия',
  quest: 'Линии истории',
  rule: 'Канон',
  species: 'Виды',
};

// Порядок видов для переключателя вида на экране полей профиля (все 8 имеют сиды полей). Порядок как
// в пикере создания сущности: сперва «объективный слой» (акторы/места/объекты), затем абстрактные.
export const STORY_PROFILE_FIELDS_KIND_OPTIONS: readonly {
  readonly id: StoryEntityKindId;
  readonly label: string;
}[] = [
  { id: 'character', label: kindLabels.character },
  { id: 'location', label: kindLabels.location },
  { id: 'faction', label: kindLabels.faction },
  { id: 'item', label: kindLabels.item },
  { id: 'quest', label: kindLabels.quest },
  { id: 'rule', label: kindLabels.rule },
  { id: 'species', label: kindLabels.species },
  { id: 'magic-system', label: kindLabels['magic-system'] },
];

const profileFieldKeyPattern = /^[a-z][a-z0-9_]*$/u;

export function normalizeProfileFieldsKindId(value: string): StoryEntityKindId | null {
  const result = storyEntityKindIdSchema.safeParse(value);

  return result.success ? result.data : null;
}

export function getProfileFieldsKindLabel(kindId: StoryEntityKindId | null): string {
  return kindId === null ? 'Сущности' : kindLabels[kindId];
}

export function createEmptyProfileFieldForm(): NewProfileFieldForm {
  return {
    // Privacy-by-default (Ф7): новое поле создаётся приватным, автор открывает явно.
    defaultVisibility: 'private',
    description: '',
    fieldType: 'tag_list',
    genderScope: 'all',
    group: PROFILE_FIELD_GROUP_NONE_VALUE,
    includeInContext: true,
    isRequired: false,
    key: '',
    label: '',
    newGroupLabel: '',
    promptHint: '',
    settings: createEmptyProfileFieldSettingsForm(),
    valueFormat: 'compact_tags',
  };
}

export function createEmptyProfileFieldSettingsForm(): NewProfileFieldSettingsForm {
  return {
    numberMax: '',
    numberMin: '',
    numberStep: '',
    numberUnit: '',
    selectOptionsText: '',
    tagSeparator: '; ',
  };
}

export function createProfileFieldFormWithFieldType(
  form: NewProfileFieldForm,
  fieldType: StoryProfileField['fieldType'],
): NewProfileFieldForm {
  return {
    ...form,
    fieldType,
    valueFormat: getDefaultValueFormatForFieldType(fieldType),
  };
}

export function createProfileFieldFormFromField(field: StoryProfileField): NewProfileFieldForm {
  const settings = getProfileFieldSettingsObject(field.settings);
  let formSettings = createEmptyProfileFieldSettingsForm();

  if (field.fieldType === 'number') {
    formSettings = {
      ...formSettings,
      numberMax: stringifySettingValue(settings.max),
      numberMin: stringifySettingValue(settings.min),
      numberStep: stringifySettingValue(settings.step),
      numberUnit: stringifySettingValue(settings.unit),
    };
  }

  if (field.fieldType === 'select') {
    formSettings = {
      ...formSettings,
      selectOptionsText: Array.isArray(settings.options)
        ? settings.options
            .filter((option): option is string => typeof option === 'string')
            .join('\n')
        : '',
    };
  }

  if (field.fieldType === 'tag_list') {
    formSettings = {
      ...formSettings,
      tagSeparator:
        typeof settings.separator === 'string' && settings.separator.length > 0
          ? settings.separator
          : formSettings.tagSeparator,
    };
  }

  return {
    defaultVisibility: field.defaultVisibility,
    description: field.description,
    fieldType: field.fieldType,
    genderScope: field.genderScope,
    // Явный settings.group как есть, БЕЗ валидации по словарю (словари сброшены — ключ группы
    // теперь произвольная строка из данных). Экран сам решает, показывать ли доп. опцию «(неизвестная
    // категория: <key>)», если этот key отсутствует в загруженном списке категорий проекта.
    group: getStoryProfileFieldGroupKey(settings) ?? PROFILE_FIELD_GROUP_NONE_VALUE,
    includeInContext: field.includeInContext,
    isRequired: field.isRequired,
    key: field.key,
    label: field.label,
    newGroupLabel: '',
    promptHint: field.promptHint,
    settings: formSettings,
    valueFormat: field.valueFormat,
  };
}

export function getDefaultValueFormatForFieldType(
  fieldType: StoryProfileField['fieldType'],
): StoryProfileField['valueFormat'] {
  if (fieldType === 'short_text') {
    return 'free_text';
  }

  if (fieldType === 'number') {
    return 'number';
  }

  if (fieldType === 'select') {
    return 'enum_one';
  }

  return 'compact_tags';
}

export function getValueFormatOptionsForFieldType(
  fieldType: StoryProfileField['fieldType'],
): readonly (typeof valueFormatOptions)[number][] {
  const allowedFormats = getAllowedValueFormatsForFieldType(fieldType);

  return allowedFormats
    .map((format) => valueFormatOptions.find((option) => option.value === format))
    .filter((option): option is (typeof valueFormatOptions)[number] => option !== undefined);
}

export function validateNewProfileFieldForm(form: NewProfileFieldForm): string | null {
  const label = form.label.trim();
  const key = form.key.trim();

  if (label.length === 0) {
    return 'Укажите название поля.';
  }

  if (!isProfileFieldKey(key)) {
    return 'Ключ поля должен быть в формате latin_snake_case.';
  }

  if (form.group === PROFILE_FIELD_GROUP_NEW_VALUE && form.newGroupLabel.trim().length === 0) {
    return 'Укажите название новой категории.';
  }

  if (
    form.fieldType === 'select' &&
    parseSelectOptions(form.settings.selectOptionsText).length === 0
  ) {
    return 'Добавьте хотя бы один вариант выбора.';
  }

  if (form.fieldType === 'number') {
    const min = parseOptionalNumber(form.settings.numberMin);
    const max = parseOptionalNumber(form.settings.numberMax);
    const step = parseOptionalNumber(form.settings.numberStep);

    if (min === null || max === null || step === null) {
      return 'Числовые настройки должны быть числами.';
    }

    if (min !== undefined && max !== undefined && min > max) {
      return 'Минимум не может быть больше максимума.';
    }

    if (step !== undefined && step <= 0) {
      return 'Шаг должен быть больше нуля.';
    }
  }

  return null;
}

/**
 * Результат резолва категории шаблона библиотеки при выборе шаблона на StoryProfileFieldCreateScreen
 * («Добавить из библиотеки»): шаблон несёт глобальный groupKey, которого обычно нет в проектном
 * справочнике — нужно решить, что подставить в форму ДО того, как пользователь увидит селект.
 *
 * - 'matchedProjectGroup': глобальный label совпал (без учёта регистра/локали) с существующей
 *   проектной категорией — подставляем её РЕАЛЬНЫЙ проектный key, перенос не нужен.
 * - 'pendingTransfer': глобальный key неизвестен проекту, но его label известен (справочник
 *   загрузился) — форма получает глобальный key как временное значение + запоминает label в
 *   newGroupLabel, чтобы submitLibraryTemplateGroupTransfer мог создать категорию при сабмите.
 * - 'asIs': глобальный справочник недоступен ИЛИ ключ в нём не найден — прежнее поведение (глобальный
 *   key едет в форму как есть, поле упадёт в «Прочее», если key не совпадёт ни с чем в проекте).
 */
export type LibraryTemplateGroupResolution =
  | { readonly kind: 'matchedProjectGroup'; readonly groupKey: string }
  | { readonly kind: 'pendingTransfer'; readonly groupKey: string; readonly label: string }
  | { readonly kind: 'asIs'; readonly groupKey: string };

/**
 * Чистый резолвер (см. LibraryTemplateGroupResolution) — вызывается один раз при выборе шаблона
 * (handlePickLibraryTemplate), не при каждом рендере: сверяет groupKey шаблона с уже загруженным
 * проектным справочником и (если нужно) с глобальным справочником библиотеки.
 */
export function resolveLibraryTemplateGroupOnPick(input: {
  readonly templateGroupKey: string;
  readonly projectGroups: readonly ProfileFieldGroupOptionSource[];
  /** null = глобальный справочник не удалось загрузить (сетевая ошибка и т.п.) — деградируем на
   * прежнее поведение, не блокируя выбор шаблона. */
  readonly globalGroups: readonly ProfileFieldGroupOptionSource[] | null;
}): LibraryTemplateGroupResolution {
  const { templateGroupKey, projectGroups, globalGroups } = input;

  if (
    templateGroupKey === PROFILE_FIELD_GROUP_NONE_VALUE ||
    projectGroups.some((group) => group.key === templateGroupKey)
  ) {
    // Уже валидный для проекта key (в т.ч. «без категории») — резолвить нечего.
    return { kind: 'asIs', groupKey: templateGroupKey };
  }

  const globalLabel = globalGroups?.find((group) => group.key === templateGroupKey)?.label;

  if (globalLabel === undefined) {
    // Глобальный справочник недоступен ИЛИ шаблон ссылается на ключ, которого там уже нет —
    // прежнее поведение (легаси/рукописный key едет как есть).
    return { kind: 'asIs', groupKey: templateGroupKey };
  }

  const matchedProjectGroup = projectGroups.find(
    (group) => group.label.toLocaleLowerCase('ru-RU') === globalLabel.toLocaleLowerCase('ru-RU'),
  );

  if (matchedProjectGroup !== undefined) {
    return { kind: 'matchedProjectGroup', groupKey: matchedProjectGroup.key };
  }

  return { kind: 'pendingTransfer', groupKey: templateGroupKey, label: globalLabel };
}

/**
 * Применяет LibraryTemplateGroupResolution к форме поля (после выбора шаблона из библиотеки):
 * 'matchedProjectGroup' подставляет проектный key напрямую; 'pendingTransfer' подставляет
 * глобальный key ВРЕМЕННО + запоминает label в newGroupLabel (submitLibraryTemplateGroupTransfer
 * прочитает его при сабмите); 'asIs' не трогает форму (group уже проставлен
 * libraryTemplateToProfileFieldForm).
 */
export function applyLibraryTemplateGroupResolution(
  form: NewProfileFieldForm,
  resolution: LibraryTemplateGroupResolution,
): NewProfileFieldForm {
  if (resolution.kind === 'matchedProjectGroup') {
    return { ...form, group: resolution.groupKey, newGroupLabel: '' };
  }

  if (resolution.kind === 'pendingTransfer') {
    return { ...form, group: resolution.groupKey, newGroupLabel: resolution.label };
  }

  return form;
}

/**
 * Сабмит-хелпер (см. applyLibraryTemplateGroupResolution): распознаёт «непроектный key с известным
 * label», который нужно перенести в проект ПЕРЕД сохранением поля — расширяет тот же путь, что и
 * '__new__' ветка (создание категории по label, идемпотентное на сервере). Возвращает label для
 * createProfileFieldGroup, если перенос нужен, иначе null (обычный '__new__'/существующий key —
 * вызывающая сторона обрабатывает эти случаи сама).
 */
export function resolvePendingLibraryGroupTransferLabel(
  form: NewProfileFieldForm,
  projectGroups: readonly ProfileFieldGroupOptionSource[],
): string | null {
  if (
    form.group === PROFILE_FIELD_GROUP_NONE_VALUE ||
    form.group === PROFILE_FIELD_GROUP_NEW_VALUE ||
    form.newGroupLabel.trim().length === 0 ||
    projectGroups.some((group) => group.key === form.group)
  ) {
    return null;
  }

  return form.newGroupLabel.trim();
}

export function buildProfileFieldSettings(
  form: NewProfileFieldForm,
): Record<string, number | string | readonly string[]> {
  // group — ортогонален fieldType, поэтому вливается независимо от типоспецифичной части ниже.
  // Ожидает уже РАЗРЕШЁННЫЙ groupKey: экран обязан подставить реальный key созданной категории
  // вместо PROFILE_FIELD_GROUP_NEW_VALUE до вызова этой функции (см. StoryProfileFieldCreateScreen).
  // Оба служебных значения ('' и '__new__', если он всё же долетел неразрешённым) не пишутся —
  // поле без группы валидно (падает в вики-секцию «Прочее»).
  const groupSettings =
    form.group === PROFILE_FIELD_GROUP_NONE_VALUE || form.group === PROFILE_FIELD_GROUP_NEW_VALUE
      ? {}
      : { group: form.group };

  if (form.fieldType === 'select') {
    return { options: parseSelectOptions(form.settings.selectOptionsText), ...groupSettings };
  }

  if (form.fieldType === 'number') {
    return compactSettings({
      max: parseOptionalNumber(form.settings.numberMax),
      min: parseOptionalNumber(form.settings.numberMin),
      step: parseOptionalNumber(form.settings.numberStep),
      unit: normalizeOptionalString(form.settings.numberUnit),
      ...groupSettings,
    });
  }

  if (form.fieldType === 'tag_list') {
    return { separator: form.settings.tagSeparator.trim() || '; ', ...groupSettings };
  }

  return { ...groupSettings };
}

export function createProfileFieldKeySuggestion(value: string): string {
  const transliterated = transliterateCyrillic(value.toLocaleLowerCase('ru-RU'));
  const key = transliterated
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_{2,}/gu, '_');

  if (isProfileFieldKey(key)) {
    return key;
  }

  return 'custom_field';
}

export function isProfileFieldKey(value: string): boolean {
  return profileFieldKeyPattern.test(value);
}

export function sortProfileFields(
  fields: readonly StoryProfileField[],
): readonly StoryProfileField[] {
  return [...fields].sort((left, right) => left.sortOrder - right.sortOrder);
}

export function describeFieldType(value: StoryProfileField['fieldType']): string {
  if (value === 'short_text') {
    return 'короткий текст';
  }

  if (value === 'tag_list') {
    return 'список тегов';
  }

  if (value === 'number') {
    return 'число';
  }

  return 'выбор';
}

export function describeProfileFieldValueFormat(value: StoryProfileField['valueFormat']): string {
  if (value === 'sd_visual_tags') {
    return 'SD visual';
  }

  if (value === 'compact_tags') {
    return 'compact tags';
  }

  if (value === 'free_text') {
    return 'свободный текст';
  }

  if (value === 'enum_one') {
    return 'один вариант';
  }

  if (value === 'enum_many') {
    return 'несколько вариантов';
  }

  if (value === 'number') {
    return 'числовое';
  }

  return 'диапазон';
}

export function describeProfileFieldGenderScope(value: StoryProfileField['genderScope']): string {
  return genderScopeOptions.find((option) => option.value === value)?.label ?? 'Все';
}

export function describeDefaultVisibility(value: StoryProfileField['defaultVisibility']): string {
  return value === 'private' ? 'Приватная' : 'Публичная';
}

function getAllowedValueFormatsForFieldType(
  fieldType: StoryProfileField['fieldType'],
): readonly StoryProfileField['valueFormat'][] {
  if (fieldType === 'short_text') {
    return ['free_text'];
  }

  if (fieldType === 'tag_list') {
    return ['compact_tags', 'sd_visual_tags'];
  }

  if (fieldType === 'number') {
    return ['number', 'range'];
  }

  return ['enum_one', 'enum_many'];
}

function parseSelectOptions(value: string): readonly string[] {
  return uniqueNonEmpty(value.split(/\r?\n/gu));
}

function parseOptionalNumber(value: string): number | null | undefined {
  const normalized = value.trim().replace(',', '.');

  if (normalized.length === 0) {
    return undefined;
  }

  const parsed = Number(normalized);

  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeOptionalString(value: string): string | undefined {
  const normalized = value.trim();

  return normalized.length > 0 ? normalized : undefined;
}

function compactSettings(
  settings: Record<string, number | string | null | undefined>,
): Record<string, number | string> {
  return Object.fromEntries(
    Object.entries(settings).filter((entry): entry is [string, number | string] => {
      const value = entry[1];

      return typeof value === 'number' || typeof value === 'string';
    }),
  );
}

function getProfileFieldSettingsObject(
  value: StoryProfileField['settings'],
): Record<string, unknown> {
  const candidate: unknown = value;

  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return {};
  }

  return candidate as Record<string, unknown>;
}

function stringifySettingValue(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === 'string') {
    return value;
  }

  return '';
}

function uniqueNonEmpty(values: readonly string[]): readonly string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function getProfileFieldsErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось обновить поле профиля.';
}

function transliterateCyrillic(value: string): string {
  const letters: Record<string, string> = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'e',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'i',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'h',
    ц: 'c',
    ч: 'ch',
    ш: 'sh',
    щ: 'sch',
    ъ: '',
    ы: 'y',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya',
  };

  return Array.from(value)
    .map((letter) => letters[letter] ?? letter)
    .join('');
}
