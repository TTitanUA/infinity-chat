import type { IpcResponse } from '@shared/ipc';

export type StoryProjectPickerItem = IpcResponse<'projects:list'>[number];

/**
 * Чистая (без React/сети) модель пикера проекта соавтора: только активные `interactive-story`
 * проекты, свежие по `updatedAt` — сверху. Юнит-тестируется без рендера компонента, тем же
 * паттерном, что и `copilot-panel-model.ts` рядом.
 */
export function selectStoryProjectsForPicker(
  projects: readonly StoryProjectPickerItem[],
): readonly StoryProjectPickerItem[] {
  return projects
    .filter((project) => project.type === 'interactive-story' && project.status === 'active')
    .slice()
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}
