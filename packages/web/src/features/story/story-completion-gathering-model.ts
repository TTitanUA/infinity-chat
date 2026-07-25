import {
  storyCompletionGatheringSectionDependencies,
  storyCompletionGatheringSectionIds,
  type StoryCompletionGathering,
  type StoryCompletionGatheringSectionId,
} from '@shared/story-completion';

// Оркестратор сбора итогов сцены (00plans/story-completion-gathering-plan.md, п.5): чистые функции,
// которые решают, какие секции можно прогнать прямо сейчас, и читают итоговый статус сбора. Порядок
// волн (tail-checkpoint → scene-summary → canon-events → {canon-facts; 4 остальных параллельно})
// задаётся не здесь, а картой зависимостей `storyCompletionGatheringSectionDependencies` (единый
// источник истины с сервером) — эта модель лишь применяет её к текущему состоянию.

export const STORY_COMPLETION_GATHERING_SECTION_LABELS: Readonly<
  Record<StoryCompletionGatheringSectionId, string>
> = {
  'tail-checkpoint': 'Чекпоинт хвоста',
  'scene-summary': 'Итог сцены',
  'canon-events': 'Вехи канона',
  'canon-facts': 'Факты канона',
  storylines: 'Сюжетные линии',
  relations: 'Связи',
  attributes: 'Атрибуты персонажей',
  beliefs: 'Убеждения',
  phantoms: 'Фантомы',
};

// Клиентское расширение персистентного статуса секции ('pending'|'done'|'failed'|'skipped'):
// 'running' существует ТОЛЬКО на клиенте, пока идёт in-flight RPC — сервер такой статус никогда не
// пишет (см. storyCompletionGatheringSectionStateSchema).
export type StoryCompletionGatheringSectionUiStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'skipped'
  | 'failed';

export function getCompletionGatheringSectionUiStatus(
  gathering: StoryCompletionGathering,
  section: StoryCompletionGatheringSectionId,
  inFlight: ReadonlySet<StoryCompletionGatheringSectionId>,
): StoryCompletionGatheringSectionUiStatus {
  if (inFlight.has(section)) {
    return 'running';
  }

  return gathering.sections[section].status;
}

export function getCompletionGatheringSectionStatusLabel(
  status: StoryCompletionGatheringSectionUiStatus,
): string {
  switch (status) {
    case 'pending':
      return 'ожидает';
    case 'running':
      return 'выполняется…';
    case 'done':
      return 'готово';
    case 'skipped':
      return 'пропущена (модель не настроена)';
    case 'failed':
      return 'ошибка';
  }
}

function isSectionDependencySatisfied(
  gathering: StoryCompletionGathering,
  dependency: StoryCompletionGatheringSectionId,
): boolean {
  const status = gathering.sections[dependency].status;

  if (status === 'done' || status === 'skipped') {
    return true;
  }

  // Для зависимых от scene-summary достаточно, что партиал уже лёг (сервер персистит партиал и
  // статус одним read-merge-write, но клиент подстраховывается от гонки между двумя полями).
  if (dependency === 'scene-summary') {
    return gathering.partials.sceneSummary !== undefined;
  }

  return false;
}

/**
 * pending-секции, чьи зависимости удовлетворены и которые не гоняются прямо сейчас. Порядок волн
 * (tail-checkpoint → scene-summary → canon-events → остальные) следует из
 * storyCompletionGatheringSectionDependencies: пока зависимость не done|skipped, секция не попадёт
 * в результат — оркестратор в компоненте вызывает эту функцию в цикле после каждой волны.
 */
export function selectRunnableCompletionSections(
  gathering: StoryCompletionGathering,
  inFlight: ReadonlySet<StoryCompletionGatheringSectionId>,
): StoryCompletionGatheringSectionId[] {
  return storyCompletionGatheringSectionIds.filter((section) => {
    if (gathering.sections[section].status !== 'pending' || inFlight.has(section)) {
      return false;
    }

    return storyCompletionGatheringSectionDependencies[section].every((dependency) =>
      isSectionDependencySatisfied(gathering, dependency),
    );
  });
}

export function isGatheringComplete(gathering: StoryCompletionGathering): boolean {
  return storyCompletionGatheringSectionIds.every((section) => {
    const status = gathering.sections[section].status;

    return status === 'done' || status === 'skipped';
  });
}

export function hasGatheringFailures(gathering: StoryCompletionGathering): boolean {
  return storyCompletionGatheringSectionIds.some(
    (section) => gathering.sections[section].status === 'failed',
  );
}

// «Продолжить сбор» показывается, если есть что дособрать (pending) или что-то упало (failed) —
// в обоих случаях повторный вход на экран должен предложить действие, а не молчать.
export function hasGatheringPendingOrFailed(gathering: StoryCompletionGathering): boolean {
  return storyCompletionGatheringSectionIds.some((section) => {
    const status = gathering.sections[section].status;

    return status === 'pending' || status === 'failed';
  });
}

// «Завершить с пропусками» показывается, когда собирать больше нечего (pending нет), но не всё
// удалось (failed/skipped есть) — иначе сбор давно завершился бы автоматически.
export function hasGatheringGaps(gathering: StoryCompletionGathering): boolean {
  const hasPending = storyCompletionGatheringSectionIds.some(
    (section) => gathering.sections[section].status === 'pending',
  );

  if (hasPending) {
    return false;
  }

  return storyCompletionGatheringSectionIds.some((section) => {
    const status = gathering.sections[section].status;

    return status === 'failed' || status === 'skipped';
  });
}
