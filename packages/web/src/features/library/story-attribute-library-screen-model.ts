import type { IpcResponse } from '@shared/ipc';
import {
  getStoryProfileFieldGroupKey,
  STORY_DEFAULT_FIELD_GROUP_SEEDS,
} from '@shared/story-profile-field-groups';
import {
  buildFieldGroupOptions,
  buildProfileFieldSettings,
  createEmptyProfileFieldForm,
  createProfileFieldFormFromField,
  PROFILE_FIELD_GROUP_NEW_VALUE,
  validateNewProfileFieldForm,
  type NewProfileFieldForm,
  type StoryProfileField,
} from '@features/story/story-profile-fields-screen-model';

/**
 * The global attribute library reuses the project profile-field form shape (type/format/settings/
 * visibility/gender) and adds the library-only `isNsfw` flag. Templates are kind-agnostic in the DB
 * but the CRUD screen authors character attributes for now (decision: «пока CRUD для персонажей»).
 */
export type StoryAttributeLibraryTemplate = IpcResponse<'storyLibrary:listTemplates'>[number];

export type LibraryTemplateForm = NewProfileFieldForm & {
  readonly isNsfw: boolean;
};

export const LIBRARY_TEMPLATE_KIND = 'character';

/**
 * Опции категории для library-редактора: библиотека глобальная (не привязана к проекту), поэтому
 * не может читать справочник категорий конкретного проекта — использует ДЕФОЛТ-СИДЫ character
 * (то, с чем стартует любой новый Story-проект). Кастомные категории пользователя остаются
 * проектными и здесь не видны — тот же компромисс, с которым уже живёт `libraryTemplateToProfileFieldForm`
 * (шаблон переносит group как строку, доверяя, что она что-то значит в целевом проекте).
 */
export function getLibraryFieldGroupOptions(): readonly {
  readonly label: string;
  readonly value: string;
}[] {
  // «+ Новая категория…» здесь недоступна: категории создаются В ПРОЕКТЕ (createProfileFieldGroup
  // требует projectId), а библиотека глобальная — шаблону можно назначить только дефолтную.
  return buildFieldGroupOptions(STORY_DEFAULT_FIELD_GROUP_SEEDS[LIBRARY_TEMPLATE_KIND]).filter(
    (option) => option.value !== PROFILE_FIELD_GROUP_NEW_VALUE,
  );
}

/**
 * Лейбл категории шаблона для меты в списке библиотеки: settings.group → название дефолт-сида
 * character. Неизвестный ключ (легаси/рукописный) показываем как есть — честнее, чем прятать;
 * отсутствие категории → null (мета не выводится).
 */
export function describeLibraryFieldGroup(template: StoryAttributeLibraryTemplate): string | null {
  const groupKey = getStoryProfileFieldGroupKey(template.settings);

  if (groupKey === null) {
    return null;
  }

  const seed = STORY_DEFAULT_FIELD_GROUP_SEEDS[LIBRARY_TEMPLATE_KIND].find(
    (candidate) => candidate.key === groupKey,
  );

  return seed?.label ?? groupKey;
}

export function createEmptyLibraryTemplateForm(): LibraryTemplateForm {
  return { ...createEmptyProfileFieldForm(), isNsfw: false };
}

export function createLibraryTemplateFormFromTemplate(
  template: StoryAttributeLibraryTemplate,
): LibraryTemplateForm {
  const { isNsfw, ...rest } = template;
  // Reuse the profile-field form mapper (it only reads the shared schema fields). The synthesized
  // profile-field-only keys below are ignored by the mapper but satisfy its parameter type.
  const field: StoryProfileField = {
    ...rest,
    projectId: '',
    storagePath: `attributes.${template.key}`,
    isSystem: false,
    isEnabled: true,
  };

  return { ...createProfileFieldFormFromField(field), isNsfw };
}

export function validateLibraryTemplateForm(form: LibraryTemplateForm): string | null {
  return validateNewProfileFieldForm(form);
}

/**
 * Project-side: turn a library template into a project profile-field draft (drops the library-only
 * `isNsfw` flag). Feeds the «добавить из библиотеки» picker on the field-create screen.
 */
export function libraryTemplateToProfileFieldForm(
  template: StoryAttributeLibraryTemplate,
): NewProfileFieldForm {
  const form = createLibraryTemplateFormFromTemplate(template);

  return {
    defaultVisibility: form.defaultVisibility,
    description: form.description,
    fieldType: form.fieldType,
    genderScope: form.genderScope,
    group: form.group,
    includeInContext: form.includeInContext,
    isRequired: form.isRequired,
    key: form.key,
    label: form.label,
    newGroupLabel: form.newGroupLabel,
    promptHint: form.promptHint,
    settings: form.settings,
    valueFormat: form.valueFormat,
  };
}

export function buildLibraryTemplateSettings(
  form: LibraryTemplateForm,
): ReturnType<typeof buildProfileFieldSettings> {
  return buildProfileFieldSettings(form);
}

export function getLibraryErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось обновить библиотеку атрибутов.';
}

export function sortLibraryTemplates(
  templates: readonly StoryAttributeLibraryTemplate[],
): readonly StoryAttributeLibraryTemplate[] {
  return [...templates].sort(
    (left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key),
  );
}
