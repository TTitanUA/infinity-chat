import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildSceneClearAllConditionsEdit,
  buildSceneConcealedPresenceEdit,
  buildScenePerceptionReplaceEdit,
  buildScenePresenceEdit,
  formatSceneChangeLabel,
  selectAddableSceneCharacters,
  selectSceneChangesNewestFirst,
  selectSceneCodexLocations,
  isSceneEntityConcealed,
  isSceneEntityPresent,
  removeScenePerceptionEntry,
  scenePerceptionDraftDiffers,
  selectSceneEntityConditions,
  selectSceneEntityGoals,
  selectSceneEntityPerception,
  selectSceneEntityPositions,
  setScenePerceptionText,
  toggleScenePerceptionPin,
  STORY_SCENE_ACTOR_INITIATIVE_OPTIONS,
  STORY_SCENE_ACTOR_VOICE_OPTIONS,
  type ScenePerceptionEntry,
  type SceneControlNpc,
} from '@features/story/session/story-scene-control-model';

type LiveSceneState = IpcResponse<'storyScenes:getLiveSceneState'>;

function live(overrides: Partial<LiveSceneState> = {}): LiveSceneState {
  return {
    snapshotId: 'snapshot-1',
    location: 'Кухня',
    timeBlock: 'вечер',
    present: ['anna'],
    concealedPresent: [],
    positions: [
      { entityId: 'anna', pose: 'стоит у окна' },
      { entityId: 'max', pose: 'в дверях' },
    ],
    conditions: { anna: [{ tag: 'устала', since: 1 }] },
    goals: { anna: [{ id: 'goal-1', text: 'узнать правду', status: 'active', since: 1 }] },
    perceptionLog: {
      anna: [
        { turnIndex: 1, text: 'Макс прячет письмо.' },
        { turnIndex: 2, text: 'Макс нервничает.', pinned: true },
      ],
    },
    sceneChanges: [
      { turnIndex: 3, kind: 'location-changed', detail: 'Локация: Лес' },
      { turnIndex: 5, kind: 'character-added', detail: 'Добавлен персонаж: Сашка', entityId: 'sasha' },
    ],
    entities: [
      { entityId: 'anna', label: 'Анна', name: 'Анна', kindId: 'character' },
      { entityId: 'max', label: 'Макс', name: 'Макс', kindId: 'character' },
      { entityId: 'sasha', label: 'Сашка', name: 'Сашка', kindId: 'character' },
      { entityId: 'forest', label: 'Лес', name: 'Лес', kindId: 'location' },
      { entityId: 'river', label: 'Река', name: 'Река', kindId: 'location' },
    ],
    ...overrides,
  };
}

describe('story scene control model', () => {
  it('reads presence membership and toggles it via a full-list edit', () => {
    expect(isSceneEntityPresent(['anna', 'max'], 'anna')).toBe(true);
    expect(isSceneEntityPresent(['anna'], 'max')).toBe(false);

    expect(buildScenePresenceEdit(['anna'], [], 'max', true)).toEqual({
      present: ['anna', 'max'],
    });
    expect(buildScenePresenceEdit(['anna', 'max'], [], 'max', false)).toEqual({
      present: ['anna'],
    });
    // Re-adding an already-present entity does not duplicate it.
    expect(buildScenePresenceEdit(['anna', 'max'], [], 'max', true)).toEqual({
      present: ['anna', 'max'],
    });
  });

  it('reads concealed membership and toggles it via a full-list edit', () => {
    expect(isSceneEntityConcealed(['max'], 'max')).toBe(true);
    expect(isSceneEntityConcealed(['max'], 'anna')).toBe(false);

    expect(buildSceneConcealedPresenceEdit(['anna'], 'max', true)).toEqual({
      concealedPresent: ['anna', 'max'],
    });
    expect(buildSceneConcealedPresenceEdit(['anna', 'max'], 'max', false)).toEqual({
      concealedPresent: ['anna'],
    });
    // Re-concealing an already-concealed entity does not duplicate it.
    expect(buildSceneConcealedPresenceEdit(['anna', 'max'], 'max', true)).toEqual({
      concealedPresent: ['anna', 'max'],
    });
  });

  it('drops a character from concealedPresent when taken out of present in the same edit', () => {
    // Not concealed → taking out of present leaves concealedPresent untouched (no-op field).
    expect(buildScenePresenceEdit(['anna', 'max'], [], 'max', false)).toEqual({
      present: ['anna'],
    });
    // Concealed → taking out of present purges it from concealedPresent too, in the SAME edit.
    expect(buildScenePresenceEdit(['anna', 'max'], ['max'], 'max', false)).toEqual({
      present: ['anna'],
      concealedPresent: [],
    });
  });

  it('selects addable characters (kind=character, excluding cast + player) and codex locations', () => {
    const state = live();

    // anna/max уже в касте, sasha — добавляем; локации в персонажи не попадают.
    expect(selectAddableSceneCharacters(state, ['anna', 'max']).map((option) => option.entityId)).toEqual([
      'sasha',
    ]);
    // Роль игрока (anna) тоже исключаем через excludeEntityIds.
    expect(
      selectAddableSceneCharacters(state, ['max', 'anna', 'sasha']),
    ).toEqual([]);

    expect(selectSceneCodexLocations(state).map((option) => option.label)).toEqual(['Лес', 'Река']);
  });

  it('lists scene changes newest-first and formats a labelled changelog line', () => {
    const ordered = selectSceneChangesNewestFirst(live());

    expect(ordered.map((entry) => entry.turnIndex)).toEqual([5, 3]);
    expect(formatSceneChangeLabel(ordered[0]!)).toBe('Добавлен персонаж: Сашка · ход 5');
  });

  it('builds a bulk clear edit with one clear delta per current condition', () => {
    expect(
      buildSceneClearAllConditionsEdit('anna', [
        { tag: 'устала', since: 1 },
        { tag: 'испугана', since: 3, severity: 'сильное' },
      ]),
    ).toEqual({
      conditionDeltas: [
        { entityId: 'anna', op: 'clear', tag: 'устала' },
        { entityId: 'anna', op: 'clear', tag: 'испугана' },
      ],
    });
    // No conditions → empty delta (the merge layer just leaves state unchanged).
    expect(buildSceneClearAllConditionsEdit('anna', [])).toEqual({ conditionDeltas: [] });
  });

  it('edits, pins and removes perception entries immutably', () => {
    const entries: ScenePerceptionEntry[] = [
      { turnIndex: 1, text: 'Первое' },
      { turnIndex: 2, text: 'Второе', pinned: true },
    ];

    const edited = setScenePerceptionText(entries, 0, 'Изменено');
    expect(edited[0]).toEqual({ turnIndex: 1, text: 'Изменено' });
    expect(edited[1]).toBe(entries[1]);
    expect(entries[0]?.text).toBe('Первое');

    const pinnedToggled = toggleScenePerceptionPin(entries, 0);
    expect(pinnedToggled[0]?.pinned).toBe(true);
    const unpinned = toggleScenePerceptionPin(entries, 1);
    expect(unpinned[1]?.pinned).toBe(false);

    const removed = removeScenePerceptionEntry(entries, 0);
    expect(removed).toHaveLength(1);
    expect(removed[0]?.text).toBe('Второе');
  });

  it('builds a perception replace edit that trims text, drops empties and keeps pins', () => {
    const edit = buildScenePerceptionReplaceEdit('anna', [
      { turnIndex: 1, text: '  заметил письмо  ', pinned: true },
      { turnIndex: 2, text: '   ' },
      { turnIndex: 3, text: 'нервничает' },
    ]);

    expect(edit).toEqual({
      perceptionReplace: {
        anna: [
          { turnIndex: 1, text: 'заметил письмо', pinned: true },
          { turnIndex: 3, text: 'нервничает' },
        ],
      },
    });
  });

  it('detects whether a perception draft diverges from the saved window', () => {
    const saved: ScenePerceptionEntry[] = [{ turnIndex: 1, text: 'Заметка', pinned: true }];

    expect(scenePerceptionDraftDiffers(saved, saved)).toBe(false);
    // Trailing/leading whitespace alone is not a real change.
    expect(scenePerceptionDraftDiffers([{ turnIndex: 1, text: 'Заметка ', pinned: true }], saved)).toBe(
      false,
    );
    expect(scenePerceptionDraftDiffers([{ turnIndex: 1, text: 'Другое', pinned: true }], saved)).toBe(
      true,
    );
    expect(scenePerceptionDraftDiffers([{ turnIndex: 1, text: 'Заметка' }], saved)).toBe(true);
    expect(scenePerceptionDraftDiffers([], saved)).toBe(true);
  });

  it('selects per-entity slices of the live scene state', () => {
    const state = live();

    expect(selectSceneEntityPositions(state, 'anna')).toEqual([
      { entityId: 'anna', pose: 'стоит у окна' },
    ]);
    expect(selectSceneEntityConditions(state, 'anna')).toEqual([{ tag: 'устала', since: 1 }]);
    expect(selectSceneEntityConditions(state, 'max')).toEqual([]);
    expect(selectSceneEntityGoals(state, 'anna')).toEqual([
      { id: 'goal-1', text: 'узнать правду', status: 'active', since: 1 },
    ]);

    const perception = selectSceneEntityPerception(state, 'anna');
    expect(perception).toHaveLength(2);
    expect(perception[1]).toEqual({ turnIndex: 2, text: 'Макс нервничает.', pinned: true });
    // Returned entries are cloned, not the live references.
    expect(perception[0]).not.toBe(state.perceptionLog.anna?.[0]);
    expect(selectSceneEntityPerception(state, 'max')).toEqual([]);
  });

  it('exposes initiative/voice option lists covering the full scale and a tuned SceneControlNpc shape', () => {
    expect(STORY_SCENE_ACTOR_INITIATIVE_OPTIONS.map((option) => option.value)).toEqual([
      'low',
      'med',
      'high',
    ]);
    expect(STORY_SCENE_ACTOR_VOICE_OPTIONS.map((option) => option.value)).toEqual([
      'terse',
      'natural',
      'verbose',
    ]);

    const npc: SceneControlNpc = {
      entityId: 'anna',
      label: 'Анна',
      initiative: 'high',
      voice: 'terse',
    };
    expect(npc.initiative).toBe('high');
    expect(npc.voice).toBe('terse');
  });
});
