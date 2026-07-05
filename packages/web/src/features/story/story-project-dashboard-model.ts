import type { IpcResponse } from '@shared/ipc';
import { getStoryScenePhase, isStorySceneSession } from './story-scene-screen-model';
import {
  getStoryEntityLayerId,
  type StoryCodexEntity,
  type StoryHubLayerId,
  type StoryHubSession,
} from './story-project-hub-map-model';

export type StoryReadinessChecklistItem = IpcResponse<'storyReadiness:getChecklist'>['items'][number];
export type StoryProjectDashboardStorySetup = {
  readonly draftMarkdown: string;
  readonly parameters?: { readonly genres: readonly string[] } | undefined;
};

export type StoryDashboardCardId = 'concept' | 'world' | 'preparation' | 'play';

export type StoryDashboardCard = {
  readonly id: StoryDashboardCardId;
  readonly title: string;
  readonly meta: string;
  readonly badge: { readonly label: string; readonly tone: 'default' | 'warning' | 'success' } | null;
};

const DASHBOARD_LAYER_IDS = [
  'characters',
  'groups',
  'locations',
  'items',
  'canon',
  'storylines',
] as const;

export function countStoryDraftWords(draftMarkdown: string): number {
  const trimmed = draftMarkdown.trim();

  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/u).length;
}

// Сцены = сессии story.sessionKind==='scene' (isStorySceneSession), сгруппированные по фазе
// подготовки/игры. Переиспользует getStoryScenePhase, а не дублирует чтение settings.story.phase.
export function groupStorySceneSessionsByPhase(
  sessions: readonly StoryHubSession[],
): Record<'draft' | 'ready' | 'playing' | 'completed', StoryHubSession[]> {
  const groups: Record<'draft' | 'ready' | 'playing' | 'completed', StoryHubSession[]> = {
    draft: [],
    ready: [],
    playing: [],
    completed: [],
  };

  for (const session of sessions) {
    if (!isStorySceneSession(session)) {
      continue;
    }

    const phase = getStoryScenePhase(session);

    if (phase === 'draft' || phase === 'ready' || phase === 'playing' || phase === 'completed') {
      groups[phase].push(session);
    }
  }

  return groups;
}

export function countPendingCompletionReviews(sessions: readonly StoryHubSession[]): number {
  return sessions.filter(hasPendingCompletionReview).length;
}

function hasPendingCompletionReview(session: StoryHubSession): boolean {
  const settings = session.settings;

  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return false;
  }

  const story = (settings as Record<string, unknown>).story;

  if (typeof story !== 'object' || story === null || Array.isArray(story)) {
    return false;
  }

  const completionReview = (story as Record<string, unknown>).completionReview;

  if (typeof completionReview !== 'object' || completionReview === null || Array.isArray(completionReview)) {
    return false;
  }

  return (completionReview as Record<string, unknown>).status === 'pending';
}

export type StoryDashboardLayerStat = {
  readonly count: number;
  readonly layer: { readonly id: StoryHubLayerId; readonly label: string };
};

const DASHBOARD_LAYER_LABELS: Record<StoryHubLayerId, string> = {
  canon: 'Канон',
  characters: 'Персонажи',
  groups: 'Группы',
  items: 'Предметы',
  locations: 'Локации',
  scenes: 'Сцены',
  storylines: 'Линии истории',
};

/**
 * layerStats для карточки «Мир» и чек-листа (Ф5-снос hubView): раньше считалось из storyMapNodes
 * канваса (там были только сущности, попавшие на карту); теперь source-of-truth — entities
 * напрямую, без прогона через StoryMapNode (карта строит ноды только для character/faction/
 * location, а счётчик «Мир» должен видеть все 6 доменных категорий, включая предметы/канон/линии).
 */
export function buildStoryDashboardLayerStats(
  entities: readonly StoryCodexEntity[],
): readonly StoryDashboardLayerStat[] {
  return DASHBOARD_LAYER_IDS.map((layerId) => ({
    count: entities.filter((entity) => getStoryEntityLayerId(entity.kindId) === layerId).length,
    layer: { id: layerId, label: DASHBOARD_LAYER_LABELS[layerId] },
  }));
}

/**
 * 4 карточки деятельности («Что дальше» рядом, отдельно): счётчики берутся из уже загруженных
 * hub-данных (layerStats/storySetup/sessions), без новых RPC-вызовов — под Ф2 «дешёвые данные».
 */
export function buildStoryDashboardCards(input: {
  readonly layerStats: readonly StoryDashboardLayerStat[];
  readonly sessions: readonly StoryHubSession[];
  readonly storySetup: StoryProjectDashboardStorySetup;
}): StoryDashboardCard[] {
  const wordCount = countStoryDraftWords(input.storySetup.draftMarkdown);
  const genres = input.storySetup.parameters?.genres ?? [];
  const worldCounts = DASHBOARD_LAYER_IDS.map(
    (layerId) => input.layerStats.find((stat) => stat.layer.id === layerId)?.count ?? 0,
  );
  const worldTotal = worldCounts.reduce((sum, count) => sum + count, 0);
  const scenesByPhase = groupStorySceneSessionsByPhase(input.sessions);
  const preparationCount = scenesByPhase.draft.length + scenesByPhase.ready.length;
  const pendingReviewCount = countPendingCompletionReviews(scenesByPhase.completed);

  return [
    {
      id: 'concept',
      title: 'Замысел',
      meta:
        wordCount === 0
          ? 'Черновик пока пуст.'
          : `Черновик · ${wordCount} слов${genres.length > 0 ? ` · ${genres.join(', ')}` : ''}.`,
      badge: wordCount === 0 ? { label: 'пусто', tone: 'warning' } : null,
    },
    {
      id: 'world',
      title: 'Мир',
      meta: `${worldCounts[0]} персонажей · ${worldCounts[1]} групп · ${worldCounts[2]} локаций · ${worldCounts[3]} предметов · ${worldCounts[4]} фактов канона · ${worldCounts[5]} линий.`,
      badge: worldTotal === 0 ? { label: 'пусто', tone: 'warning' } : null,
    },
    {
      id: 'preparation',
      title: 'Подготовка',
      meta: `${scenesByPhase.draft.length} в черновике · ${scenesByPhase.ready.length} готово к игре.`,
      badge: preparationCount === 0 ? null : { label: `${preparationCount}`, tone: 'default' },
    },
    {
      id: 'play',
      title: 'Игра и последствия',
      meta: `${scenesByPhase.playing.length} идёт · ${scenesByPhase.completed.length} завершено.`,
      badge:
        pendingReviewCount > 0
          ? { label: `ревью ждёт: ${pendingReviewCount}`, tone: 'warning' }
          : null,
    },
  ];
}

export type StoryWorldCardTarget = {
  readonly entityId: string;
  readonly kindId: 'character' | 'faction' | 'location' | 'item';
};

const WORLD_CARD_KIND_ORDER: readonly StoryWorldCardTarget['kindId'][] = [
  'character',
  'faction',
  'location',
  'item',
];

/**
 * Куда ведёт карточка «Мир» (Ф3c): кодекс-вики первой вики-способной сущности — в порядке TOC
 * (персонажи → группы → локации → предметы, внутри вида по алфавиту), чтобы клик открывал ту же
 * «первую страницу», что и оглавление вики. Канвас с клика карточки убран по фидбеку playtest'а
 * (2026-07-03): дефолтная поверхность мира — вики, карта остаётся отдельной кнопкой. null =
 * вики-способных сущностей нет, вызывающая сторона решает фолбэк (карта со слоем создания).
 */
export function resolveStoryWorldCardTarget(
  entities: readonly StoryCodexEntity[],
): StoryWorldCardTarget | null {
  for (const kindId of WORLD_CARD_KIND_ORDER) {
    const candidates = entities
      .filter((entity) => entity.kindId === kindId)
      .sort((left, right) =>
        (left.name?.trim() || left.label).localeCompare(right.name?.trim() || right.label, 'ru-RU'),
      );

    const first = candidates[0];

    if (first !== undefined) {
      return { entityId: first.id, kindId };
    }
  }

  return null;
}

export type StoryDashboardChecklistNavigation =
  | { readonly type: 'completion-review'; readonly sessionId: string }
  | { readonly type: 'scene'; readonly sceneId: string }
  | { readonly type: 'entity'; readonly kindId: StoryCodexEntity['kindId']; readonly entityId: string }
  | { readonly type: 'entity-unresolved' }
  | { readonly type: 'draft' };

/**
 * Маппинг пункта чек-листа → куда навигировать. Для target.type==='entity' сущность нужно найти в
 * уже загруженном кодексе, чтобы понять её kindId (экран открывается по виду: персонаж/локация/…).
 * Если сущность не нашлась (устарела/архивирована) — 'entity-unresolved', вызывающая сторона решает,
 * что показать (например тост «сущность недоступна»), вместо падения на undefined route.
 */
export function resolveStoryReadinessChecklistNavigation(
  item: StoryReadinessChecklistItem,
  entities: readonly StoryCodexEntity[],
): StoryDashboardChecklistNavigation {
  const target = item.target;

  if (target.type === 'completion-review') {
    return { type: 'completion-review', sessionId: target.id };
  }

  if (target.type === 'scene') {
    return { type: 'scene', sceneId: target.id };
  }

  if (target.type === 'draft') {
    return { type: 'draft' };
  }

  // Осталась ветка target.type === 'entity' — TS теряет narrowing внутри Array.find колбэка при
  // обращении к внешнему item.target напрямую (замыкание не наследует control-flow сужение), поэтому
  // targetEntityId зафиксирован локальной константой до колбэка.
  const targetEntityId = target.id;
  const entity = entities.find((candidate) => candidate.id === targetEntityId);

  if (entity === undefined) {
    return { type: 'entity-unresolved' };
  }

  return { type: 'entity', kindId: entity.kindId, entityId: entity.id };
}

export type StoryDashboardCardTarget =
  | { readonly type: 'scene'; readonly sceneId: string }
  | { readonly type: 'completion-review'; readonly sessionId: string }
  | { readonly type: 'none' };

/**
 * Куда ведёт карточка «Подготовка» (Ф5-снос hubView): первая сцена в черновике, иначе первая
 * готовая к игре — обе открываются как обычная сцена (StorySceneScreen продолжает подготовку).
 * Сцен нет вовсе → 'none' (карты для этого больше нет — чек-лист и так предложит создать сцену
 * через соавтора).
 */
export function resolveStoryPreparationCardTarget(
  sessions: readonly StoryHubSession[],
): StoryDashboardCardTarget {
  const scenesByPhase = groupStorySceneSessionsByPhase(sessions);
  const draftScene = scenesByPhase.draft[0];

  if (draftScene !== undefined) {
    return { type: 'scene', sceneId: draftScene.id };
  }

  const readyScene = scenesByPhase.ready[0];

  if (readyScene !== undefined) {
    return { type: 'scene', sceneId: readyScene.id };
  }

  return { type: 'none' };
}

/**
 * Куда ведёт карточка «Игра и последствия»: сцена, которая сейчас идёт, иначе первая завершённая
 * сцена с ревью последствий в статусе pending (существующий путь completion review). Ни того ни
 * другого нет → 'none'.
 */
export function resolveStoryPlayCardTarget(
  sessions: readonly StoryHubSession[],
): StoryDashboardCardTarget {
  const scenesByPhase = groupStorySceneSessionsByPhase(sessions);
  const playingScene = scenesByPhase.playing[0];

  if (playingScene !== undefined) {
    return { type: 'scene', sceneId: playingScene.id };
  }

  const pendingReviewScene = scenesByPhase.completed.find(hasPendingCompletionReview);

  if (pendingReviewScene !== undefined) {
    return { type: 'completion-review', sessionId: pendingReviewScene.id };
  }

  return { type: 'none' };
}
