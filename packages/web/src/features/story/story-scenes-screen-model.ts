import {
  groupStorySceneSessionsByPhase,
  hasPendingCompletionReview,
} from './story-project-dashboard-model';
import type { StoryHubSession } from './story-project-hub-map-model';

// Префилл соавтора для пустого списка сцен и пустых карточек «Подготовка»/«Игра» на пульте:
// ручного создания сцены в UI нет — сцены рождает соавтор (scene.propose), поэтому просим его
// предложить первую сцену. Единственный источник текста — и пульт, и экран сцен берут отсюда.
export const COPILOT_FIRST_SCENE_PROMPT =
  'Предложи первую сцену истории: участников, место и завязку, чтобы можно было начать играть.';

export type StoryScenesSectionId = 'playing' | 'completed' | 'ready' | 'draft';

export type StoryScenesListRow = {
  readonly id: string;
  readonly title: string;
  readonly updatedLabel: string;
  // Завершённая сцена с ревью последствий в статусе pending — строка подсвечивает, что итоги
  // ждут решения автора (тот же смысл, что бейдж «ревью ждёт» на плитке пульта).
  readonly pendingReview: boolean;
};

export type StoryScenesListSection = {
  readonly id: StoryScenesSectionId;
  readonly title: string;
  readonly rows: readonly StoryScenesListRow[];
};

const SECTION_ORDER: readonly { id: StoryScenesSectionId; title: string }[] = [
  { id: 'playing', title: 'Идут' },
  { id: 'completed', title: 'Завершённые' },
  { id: 'ready', title: 'Готовы к игре' },
  { id: 'draft', title: 'Черновики' },
];

// Таймзона пиннится, как во всех дат-форматтерах фич (project-list-model/chat-message-model/...):
// иначе метка «Обновлена ...» дрейфует по системной таймзоне процесса (и тесты вместе с ней).
const updatedDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Kiev',
});

function formatUpdatedLabel(session: StoryHubSession): string {
  // lastMessageAt точнее отражает «жизнь» сцены (последний ход), updatedAt — фолбэк для сцен без
  // единого сообщения (черновики подготовки).
  const timestamp = session.lastMessageAt ?? session.updatedAt;
  const parsed = new Date(timestamp);

  return Number.isNaN(parsed.getTime())
    ? 'Обновлена недавно'
    : `Обновлена ${updatedDateFormatter.format(parsed)}`;
}

function toRecencyTimestamp(session: StoryHubSession): number {
  const parsed = new Date(session.lastMessageAt ?? session.updatedAt).getTime();

  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Список сцен для экрана «Игра и последствия»: сцены-сессии проекта, сгруппированные по фазе в
 * порядке «идут → завершённые → готовы → черновики» (сначала то, во что можно играть/что ждёт
 * итогов). Пустые секции опущены; внутри секции свежие сверху (по последнему ходу/обновлению).
 */
export function buildStoryScenesListSections(
  sessions: readonly StoryHubSession[],
): readonly StoryScenesListSection[] {
  const groups = groupStorySceneSessionsByPhase(sessions);

  return SECTION_ORDER.map(({ id, title }) => ({
    id,
    title,
    rows: [...groups[id]]
      .sort((left, right) => toRecencyTimestamp(right) - toRecencyTimestamp(left))
      .map((session) => ({
        id: session.id,
        title: session.title,
        updatedLabel: formatUpdatedLabel(session),
        pendingReview: id === 'completed' && hasPendingCompletionReview(session),
      })),
  })).filter((section) => section.rows.length > 0);
}

/**
 * Куда ведёт «Открыть» у строки: черновик/готовая сцена — на экран подготовки (StorySceneScreen:
 * черновик редактируется, готовая показывает сводку с кнопкой запуска — осознанно зеркалит маршрут
 * плитки «Подготовка», resolveStoryPreparationCardTarget); идущая/завершённая открываются как
 * сессия с транскриптом (ProjectSessionScreen — там же кнопка «Итоги» для завершённых).
 */
export function resolveStorySceneRowTarget(
  sectionId: StoryScenesSectionId,
): 'preparation' | 'session' {
  return sectionId === 'draft' || sectionId === 'ready' ? 'preparation' : 'session';
}
