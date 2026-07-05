import { describe, expect, it } from 'vitest';
import {
  buildStoryDashboardCards,
  buildStoryDashboardLayerStats,
  countPendingCompletionReviews,
  countStoryDraftWords,
  groupStorySceneSessionsByPhase,
  resolveStoryPlayCardTarget,
  resolveStoryPreparationCardTarget,
  resolveStoryReadinessChecklistNavigation,
  resolveStoryWorldCardTarget,
  type StoryDashboardLayerStat,
  type StoryReadinessChecklistItem,
} from '@features/story/story-project-dashboard-model';
import type { StoryCodexEntity, StoryHubSession } from '@features/story/story-project-hub-map-model';

function scene(overrides: Partial<StoryHubSession> = {}): StoryHubSession {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Утро забот',
    status: 'active',
    settings: {
      story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true },
    },
    storyTimeOrdinal: null,
    storyTimeLabel: null,
    createdAt: '2026-07-01T07:00:00.000Z',
    updatedAt: '2026-07-01T07:00:00.000Z',
    lastMessageAt: null,
    ...overrides,
  };
}

function completedSceneWithReviewStatus(status: 'pending' | 'applied'): StoryHubSession {
  return scene({
    id: `scene-${status}`,
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'completed',
        preparationRequired: true,
        completionReview: { status },
      },
    },
  });
}

function entity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    id: 'character-1',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'CH_ANNA_1',
    label: 'Анна',
    summary: '',
    status: 'active',
    attributes: {},
    attributeVisibility: {},
    createdAt: '2026-07-01T07:00:00.000Z',
    updatedAt: '2026-07-01T07:00:00.000Z',
    ...overrides,
  };
}

function checklistItem(
  overrides: Partial<StoryReadinessChecklistItem> = {},
): StoryReadinessChecklistItem {
  return {
    id: 'item-1',
    kind: 'no-scenes',
    title: 'В проекте пока нет сцен',
    description: '',
    target: { type: 'draft' },
    ...overrides,
  };
}

describe('countStoryDraftWords', () => {
  it('counts words in a non-empty draft', () => {
    expect(countStoryDraftWords('Утро в Пёстром Котелке было тихим.')).toBe(6);
  });

  it('returns 0 for an empty or whitespace-only draft', () => {
    expect(countStoryDraftWords('')).toBe(0);
    expect(countStoryDraftWords('   \n\t  ')).toBe(0);
  });
});

describe('groupStorySceneSessionsByPhase', () => {
  it('groups scene sessions by phase and ignores non-scene sessions', () => {
    const groups = groupStorySceneSessionsByPhase([
      scene({ id: 'draft-1' }),
      scene({ id: 'ready-1', settings: { story: { sessionKind: 'scene', phase: 'ready', preparationRequired: true } } }),
      scene({ id: 'playing-1', settings: { story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false } } }),
      completedSceneWithReviewStatus('applied'),
      scene({ id: 'chat-1', settings: {} }),
    ]);

    expect(groups.draft.map((session) => session.id)).toEqual(['draft-1']);
    expect(groups.ready.map((session) => session.id)).toEqual(['ready-1']);
    expect(groups.playing.map((session) => session.id)).toEqual(['playing-1']);
    expect(groups.completed.map((session) => session.id)).toEqual(['scene-applied']);
  });
});

describe('countPendingCompletionReviews', () => {
  it('counts only sessions with a pending completion review', () => {
    const count = countPendingCompletionReviews([
      completedSceneWithReviewStatus('pending'),
      completedSceneWithReviewStatus('applied'),
      scene(),
    ]);

    expect(count).toBe(1);
  });
});

describe('buildStoryDashboardCards', () => {
  const layerStats: readonly StoryDashboardLayerStat[] = [
    { count: 3, layer: { id: 'characters', label: 'Персонажи' } },
    { count: 1, layer: { id: 'groups', label: 'Группы' } },
    { count: 2, layer: { id: 'locations', label: 'Локации' } },
    { count: 6, layer: { id: 'items', label: 'Предметы' } },
    { count: 4, layer: { id: 'canon', label: 'Канон' } },
    { count: 5, layer: { id: 'storylines', label: 'Линии истории' } },
    { count: 0, layer: { id: 'scenes', label: 'Сцены' } },
  ];

  it('reports draft word count and genres on the concept card', () => {
    const cards = buildStoryDashboardCards({
      layerStats,
      sessions: [],
      storySetup: { draftMarkdown: 'Раз два три', parameters: { genres: ['Слайс-оф-лайф'] } },
    });

    expect(cards.find((card) => card.id === 'concept')).toMatchObject({
      meta: expect.stringContaining('3 слов'),
      badge: null,
    });
  });

  it('flags an empty draft with a warning badge', () => {
    const cards = buildStoryDashboardCards({
      layerStats,
      sessions: [],
      storySetup: { draftMarkdown: '' },
    });

    expect(cards.find((card) => card.id === 'concept')?.badge).toEqual({
      label: 'пусто',
      tone: 'warning',
    });
  });

  it('reports world entity counts from layerStats without recomputing them', () => {
    const cards = buildStoryDashboardCards({
      layerStats,
      sessions: [],
      storySetup: { draftMarkdown: '' },
    });

    expect(cards.find((card) => card.id === 'world')?.meta).toBe(
      '3 персонажей · 1 групп · 2 локаций · 6 предметов · 4 фактов канона · 5 линий.',
    );
  });

  it('splits scenes between preparation and play cards by phase', () => {
    const cards = buildStoryDashboardCards({
      layerStats,
      sessions: [
        scene({ id: 'd1' }),
        scene({ id: 'r1', settings: { story: { sessionKind: 'scene', phase: 'ready', preparationRequired: true } } }),
        scene({ id: 'p1', settings: { story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false } } }),
        completedSceneWithReviewStatus('pending'),
      ],
      storySetup: { draftMarkdown: '' },
    });

    expect(cards.find((card) => card.id === 'preparation')).toMatchObject({
      meta: '1 в черновике · 1 готово к игре.',
      badge: { label: '2', tone: 'default' },
    });
    expect(cards.find((card) => card.id === 'play')).toMatchObject({
      meta: '1 идёт · 1 завершено.',
      badge: { label: 'ревью ждёт: 1', tone: 'warning' },
    });
  });

  it('shows no play badge when there is no pending completion review', () => {
    const cards = buildStoryDashboardCards({
      layerStats,
      sessions: [completedSceneWithReviewStatus('applied')],
      storySetup: { draftMarkdown: '' },
    });

    expect(cards.find((card) => card.id === 'play')?.badge).toBeNull();
  });
});

describe('resolveStoryReadinessChecklistNavigation', () => {
  it('maps a completion-review target to its session id', () => {
    const navigation = resolveStoryReadinessChecklistNavigation(
      checklistItem({ target: { type: 'completion-review', id: 'scene-completed' } }),
      [],
    );

    expect(navigation).toEqual({ type: 'completion-review', sessionId: 'scene-completed' });
  });

  it('maps a scene target to its scene id', () => {
    const navigation = resolveStoryReadinessChecklistNavigation(
      checklistItem({ target: { type: 'scene', id: 'scene-1' } }),
      [],
    );

    expect(navigation).toEqual({ type: 'scene', sceneId: 'scene-1' });
  });

  it('maps a draft target', () => {
    const navigation = resolveStoryReadinessChecklistNavigation(
      checklistItem({ target: { type: 'draft' } }),
      [],
    );

    expect(navigation).toEqual({ type: 'draft' });
  });

  it('resolves an entity target to its kind by looking it up in the codex', () => {
    const navigation = resolveStoryReadinessChecklistNavigation(
      checklistItem({ target: { type: 'entity', id: 'character-1' } }),
      [entity({ id: 'character-1', kindId: 'character' })],
    );

    expect(navigation).toEqual({ type: 'entity', kindId: 'character', entityId: 'character-1' });
  });

  it('returns entity-unresolved when the entity cannot be found in the codex', () => {
    const navigation = resolveStoryReadinessChecklistNavigation(
      checklistItem({ target: { type: 'entity', id: 'missing' } }),
      [entity({ id: 'character-1' })],
    );

    expect(navigation).toEqual({ type: 'entity-unresolved' });
  });
});

describe('resolveStoryWorldCardTarget', () => {
  it('prefers the alphabetically first character (TOC order), like the wiki TOC', () => {
    const target = resolveStoryWorldCardTarget([
      entity({ id: 'location-1', kindId: 'location', label: 'Аптека' }),
      entity({ id: 'character-b', kindId: 'character', label: 'Борис' }),
      entity({ id: 'character-a', kindId: 'character', label: 'Яна', name: 'Анна' }),
    ]);

    // name-переопределение участвует в сортировке так же, как в TOC вики.
    expect(target).toEqual({ entityId: 'character-a', kindId: 'character' });
  });

  it('falls back through faction to location when earlier kinds are absent', () => {
    expect(
      resolveStoryWorldCardTarget([
        entity({ id: 'location-1', kindId: 'location', label: 'Аптека' }),
        entity({ id: 'faction-1', kindId: 'faction', label: 'Гильдия' }),
      ]),
    ).toEqual({ entityId: 'faction-1', kindId: 'faction' });

    expect(
      resolveStoryWorldCardTarget([entity({ id: 'location-1', kindId: 'location', label: 'Аптека' })]),
    ).toEqual({ entityId: 'location-1', kindId: 'location' });
  });

  it('falls back to an item when it is the only wiki-capable entity (item wiki exists now)', () => {
    expect(
      resolveStoryWorldCardTarget([entity({ id: 'item-1', kindId: 'item', label: 'Фонарь' })]),
    ).toEqual({ entityId: 'item-1', kindId: 'item' });
  });

  it('returns null when the codex has no wiki-capable entities', () => {
    expect(resolveStoryWorldCardTarget([])).toBeNull();
    expect(resolveStoryWorldCardTarget([entity({ id: 'rule-1', kindId: 'rule', label: 'Канон' })])).toBeNull();
  });
});

describe('buildStoryDashboardLayerStats', () => {
  it('counts entities by their 6 domain layers (items/canon/storylines included, map does not see them)', () => {
    const stats = buildStoryDashboardLayerStats([
      entity({ id: 'character-1', kindId: 'character' }),
      entity({ id: 'character-2', kindId: 'character' }),
      entity({ id: 'faction-1', kindId: 'faction' }),
      entity({ id: 'location-1', kindId: 'location' }),
      entity({ id: 'item-1', kindId: 'item' }),
      entity({ id: 'rule-1', kindId: 'rule' }),
      entity({ id: 'quest-1', kindId: 'quest' }),
    ]);

    expect(stats.map((stat) => [stat.layer.id, stat.count])).toEqual([
      ['characters', 2],
      ['groups', 1],
      ['locations', 1],
      ['items', 1],
      ['canon', 1],
      ['storylines', 1],
    ]);
  });

  // Пойман повторным UI-смоуком «Трамвай №13»: предмет из extraction падал в фолбэк canon, и
  // плитка «Мир» писала про него «1 фактов канона». Виды без своего слоя (species/magic-system)
  // остаются в каноне осознанно.
  it('keeps species and magic-system in the canon layer (deliberate fallback)', () => {
    const stats = buildStoryDashboardLayerStats([
      entity({ id: 'species-1', kindId: 'species' }),
      entity({ id: 'magic-1', kindId: 'magic-system' }),
    ]);

    expect(stats.find((stat) => stat.layer.id === 'canon')?.count).toBe(2);
    expect(stats.find((stat) => stat.layer.id === 'items')?.count).toBe(0);
  });
});

describe('resolveStoryPreparationCardTarget', () => {
  it('prefers the first draft-phase scene', () => {
    const target = resolveStoryPreparationCardTarget([
      scene({ id: 'ready-1', settings: { story: { sessionKind: 'scene', phase: 'ready', preparationRequired: true } } }),
      scene({ id: 'draft-1' }),
    ]);

    expect(target).toEqual({ type: 'scene', sceneId: 'draft-1' });
  });

  it('falls back to the first ready-phase scene when there is no draft', () => {
    const target = resolveStoryPreparationCardTarget([
      scene({ id: 'ready-1', settings: { story: { sessionKind: 'scene', phase: 'ready', preparationRequired: true } } }),
    ]);

    expect(target).toEqual({ type: 'scene', sceneId: 'ready-1' });
  });

  it('returns none when there are no scenes to prepare', () => {
    expect(resolveStoryPreparationCardTarget([])).toEqual({ type: 'none' });
    expect(
      resolveStoryPreparationCardTarget([
        scene({ id: 'playing-1', settings: { story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false } } }),
      ]),
    ).toEqual({ type: 'none' });
  });
});

describe('resolveStoryPlayCardTarget', () => {
  it('prefers the first playing scene', () => {
    const target = resolveStoryPlayCardTarget([
      completedSceneWithReviewStatus('pending'),
      scene({ id: 'playing-1', settings: { story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false } } }),
    ]);

    expect(target).toEqual({ type: 'scene', sceneId: 'playing-1' });
  });

  it('falls back to a completed scene with a pending completion review', () => {
    const target = resolveStoryPlayCardTarget([
      completedSceneWithReviewStatus('applied'),
      completedSceneWithReviewStatus('pending'),
    ]);

    expect(target).toEqual({ type: 'completion-review', sessionId: 'scene-pending' });
  });

  it('returns none when nothing is playing and no review is pending', () => {
    expect(resolveStoryPlayCardTarget([])).toEqual({ type: 'none' });
    expect(resolveStoryPlayCardTarget([completedSceneWithReviewStatus('applied')])).toEqual({
      type: 'none',
    });
  });
});
