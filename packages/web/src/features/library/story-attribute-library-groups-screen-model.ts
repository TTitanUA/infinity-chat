import type { IpcResponse } from '@shared/ipc';
import { getStoryProfileFieldGroupKey } from '@shared/story-profile-field-groups';

/**
 * Модель экрана CRUD категорий библиотеки («Категории» — второй раздел навигации библиотеки, рядом
 * с «Атрибуты»). Функционально копия чистых хелперов блока «Категории вики» экрана полей профиля
 * проекта (story-profile-fields-screen-model.ts), но категория здесь ГЛОБАЛЬНАЯ (без projectId) —
 * см. story-attribute-library-groups.ts (shared) для DTO/схем каналов storyLibrary:*Groups.
 */
export type StoryAttributeLibraryGroup = IpcResponse<'storyLibrary:listGroups'>[number];
export type StoryAttributeLibraryTemplateForGroupCount = IpcResponse<'storyLibrary:listTemplates'>[number];

/** Сортировка категорий вида: по sortOrder, затем по key — тот же порядок сравнения, что и на
 * сервере (setGroupOrder/listGroups), нужен для стабильного ↑/↓. */
export function sortLibraryGroups(
  groups: readonly StoryAttributeLibraryGroup[],
): readonly StoryAttributeLibraryGroup[] {
  return [...groups].sort(
    (left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key),
  );
}

/** Сколько уже загруженных шаблонов ссылаются на эту категорию по settings.group === group.key —
 * используется в тексте подтверждения удаления, если сервер ещё не ответил movedTemplateCount. */
export function countTemplatesInGroup(
  templates: readonly StoryAttributeLibraryTemplateForGroupCount[],
  groupKey: string,
): number {
  return templates.filter((template) => getStoryProfileFieldGroupKey(template.settings) === groupKey)
    .length;
}

/** Текст подтверждения удаления категории — вынесен в чистую функцию (тестируемо без рендера). */
export function buildDeleteLibraryGroupConfirmText(input: {
  readonly label: string;
  readonly templateCount: number;
}): string {
  return `Удалить категорию «${input.label}»? Шаблоны (${input.templateCount}) останутся без категории.`;
}

export function getLibraryGroupsErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось обновить категории библиотеки.';
}
