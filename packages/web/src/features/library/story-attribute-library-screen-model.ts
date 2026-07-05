import type { IpcResponse } from '@shared/ipc';
import { getStoryProfileFieldGroupKey } from '@shared/story-profile-field-groups';
import type { CopilotLibraryTemplateDraft } from '@features/story/copilot/copilot-panel-controller';
import {
  buildFieldGroupOptions,
  buildProfileFieldSettings,
  createEmptyProfileFieldForm,
  createProfileFieldFormFromField,
  PROFILE_FIELD_GROUP_NEW_VALUE,
  validateNewProfileFieldForm,
  type NewProfileFieldForm,
  type ProfileFieldGroupOptionSource,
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
 * Опции категории для library-редактора: из ГЛОБАЛЬНОГО справочника категорий библиотеки
 * (storyLibrary:listGroups, таблица story_attribute_library_groups, миграция 0041) — вызывающая
 * сторона грузит справочник и передаёт сюда (экран не тянет канал самостоятельно, чтобы оставаться
 * чистой функцией). Кастомные категории пользователя, созданные на экране «Категории», видны
 * наравне с системными — в отличие от прежней версии на дефолт-сидах, справочник теперь данные.
 */
export function getLibraryFieldGroupOptions(
  groups: readonly ProfileFieldGroupOptionSource[],
): readonly {
  readonly label: string;
  readonly value: string;
}[] {
  // «+ Новая категория…» здесь недоступна: категории создаются на своём экране («Категории»), а не
  // инлайн из формы шаблона — тот же компромисс, что и раньше, просто источник опций теперь данные.
  return buildFieldGroupOptions(groups).filter(
    (option) => option.value !== PROFILE_FIELD_GROUP_NEW_VALUE,
  );
}

/**
 * Лейбл категории шаблона для меты в списке библиотеки: settings.group → название категории из
 * ЗАГРУЖЕННОГО глобального справочника. Неизвестный ключ (легаси/рукописный, отсутствующий в
 * справочнике) показываем как есть — честнее, чем прятать; отсутствие категории → null (мета не
 * выводится).
 */
export function describeLibraryFieldGroup(
  template: StoryAttributeLibraryTemplate,
  groups: readonly ProfileFieldGroupOptionSource[],
): string | null {
  const groupKey = getStoryProfileFieldGroupKey(template.settings);

  if (groupKey === null) {
    return null;
  }

  const knownGroup = groups.find((candidate) => candidate.key === groupKey);

  return knownGroup?.label ?? groupKey;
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

/**
 * Направление «Принять заполняет форму»: черновик из предложения соавтора (attribute-template.create,
 * уже полностью резолвнутый payload-схемой — дефолты применены) синтезируется в
 * StoryAttributeLibraryTemplate-подобный объект и делегируется в тот же маппер, что использует режим
 * редактирования существующего шаблона. id/sortOrder/createdAt/updatedAt — заглушки: это черновик ещё
 * не сохранённого шаблона, форма их не читает (см. LibraryTemplateForm — подмножество полей формы).
 */
export function createLibraryTemplateFormFromCopilotDraft(
  draft: CopilotLibraryTemplateDraft,
): LibraryTemplateForm {
  const template: StoryAttributeLibraryTemplate = {
    id: '',
    kindId: 'character',
    key: draft.key,
    label: draft.label,
    description: draft.description,
    fieldType: draft.fieldType,
    valueFormat: draft.valueFormat,
    genderScope: draft.genderScope,
    defaultVisibility: draft.defaultVisibility,
    includeInContext: draft.includeInContext,
    isRequired: draft.isRequired,
    isNsfw: draft.isNsfw,
    promptHint: draft.promptHint,
    settings: draft.settings,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  };

  return createLibraryTemplateFormFromTemplate(template);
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
