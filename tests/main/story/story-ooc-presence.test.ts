// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
import type { StoryMechanicsStateDelta } from '@shared/story-state';
import {
  interpretStoryOocPresence,
  mergeStoryPresenceOverrideIntoDelta,
  parseStoryOocPresenceResponse,
  resolveStoryOocPresenceOverride,
  type StoryOocPresenceRosterEntry,
} from '@main/story/story-ooc-presence';

const ROSTER: StoryOocPresenceRosterEntry[] = [
  { entityId: 'hero', names: ['Артём'], isPlayer: true },
  { entityId: 'anna', names: ['Анна'], isPlayer: false },
  { entityId: 'max', names: ['Макс'], isPlayer: false },
];
const PRESENT = ['hero', 'anna', 'max'];

function stubAdapter(content: string): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: vi.fn(),
    completeChat: vi.fn(async () => ({ content, finishReason: 'stop' })),
    streamChat: vi.fn(),
  } as never;
}

describe('resolveStoryOocPresenceOverride', () => {
  it('keeps only the named survivors plus the player (isolation)', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна'], location: null },
      present: PRESENT,
      roster: ROSTER,
    });

    // Макс ушёл; игрок (Артём) остаётся всегда; порядок present сохранён.
    expect(result).toEqual({ present: ['hero', 'anna'], location: null });
  });

  it('always re-includes the player even if the model omits them', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Макс'], location: null },
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toEqual({ present: ['hero', 'max'], location: null });
  });

  it('returns null when the survivor list matches the current present and no location change', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Артём', 'Анна', 'Макс'], location: null },
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toBeNull();
  });

  it('treats an empty/omitted survivor list as no presence change (best-effort guard)', () => {
    expect(
      resolveStoryOocPresenceOverride({
        draft: { present: [], location: null },
        present: PRESENT,
        roster: ROSTER,
      }),
    ).toBeNull();

    // Опущенный present + новая локация → меняем только место, состав не трогаем.
    expect(
      resolveStoryOocPresenceOverride({
        draft: { present: undefined, location: 'Лес' },
        present: PRESENT,
        roster: ROSTER,
      }),
    ).toEqual({ present: PRESENT, location: 'Лес' });
  });

  it('applies a location change alongside a presence change', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна'], location: 'Опушка леса' },
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toEqual({ present: ['hero', 'anna'], location: 'Опушка леса' });
  });

  it('Ф5 (G-A) п.6: returns a roster member who is not in current present when the model names them', () => {
    // Ростер шире present (участник сетапа «Sam» ушёл раньше и его нет в present) — модель называет
    // его в draft.present ("вернулся"). Раньше nextPresent строился ТОЛЬКО фильтром по present, и имя
    // такого «вернувшегося» отбрасывалось молча — OOC умел только убирать.
    const rosterWithDeparted: StoryOocPresenceRosterEntry[] = [
      ...ROSTER,
      { entityId: 'sam', names: ['Сэм'], isPlayer: false },
    ];

    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна', 'Сэм'], location: null },
      present: PRESENT, // ['hero', 'anna', 'max'] — «сэм» тут нет
      roster: rosterWithDeparted,
    });

    // Макс не назван → ушёл; Сэм назван, хоть и не в present → возвращается; игрок остаётся.
    expect(result).toEqual({ present: ['hero', 'anna', 'sam'], location: null });
  });

  it('matches names case- and ё-insensitively', () => {
    const result = resolveStoryOocPresenceOverride({
      // модель написала «алена» в нижнем регистре и без ё — должно совпасть с «Алёна».
      draft: { present: ['алена'], location: null },
      present: PRESENT,
      roster: [
        { entityId: 'hero', names: ['Артём'], isPlayer: true },
        { entityId: 'anna', names: ['Алёна'], isPlayer: false },
        { entityId: 'max', names: ['Макс'], isPlayer: false },
      ],
    });

    expect(result).toEqual({ present: ['hero', 'anna'], location: null });
  });
});

describe('parseStoryOocPresenceResponse', () => {
  it('parses a clean object', () => {
    expect(parseStoryOocPresenceResponse('{"present":["Анна"],"location":null}')).toEqual({
      present: ['Анна'],
      location: null,
    });
  });

  it('parses a fenced block with a location', () => {
    expect(
      parseStoryOocPresenceResponse('```json\n{"present":["Макс"],"location":"Лес"}\n```'),
    ).toEqual({ present: ['Макс'], location: 'Лес' });
  });

  it('accepts alias keys (stays/place)', () => {
    expect(parseStoryOocPresenceResponse('{"stays":["Анна"],"place":"Поле"}')).toEqual({
      present: ['Анна'],
      location: 'Поле',
    });
  });

  it('returns undefined present when only a location is given', () => {
    expect(parseStoryOocPresenceResponse('{"location":"Лес"}')).toEqual({
      present: undefined,
      location: 'Лес',
    });
  });

  it('returns null when there is no JSON object', () => {
    expect(parseStoryOocPresenceResponse('никакого json тут нет')).toBeNull();
  });
});

describe('interpretStoryOocPresence', () => {
  it('short-circuits (no model call) when the OOC directive is empty', async () => {
    const adapter = stubAdapter('{"present":["Анна"]}');

    const result = await interpretStoryOocPresence({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      oocDirective: '   ',
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toBeNull();
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('interprets a presence directive into an override', async () => {
    const adapter = stubAdapter('{"present":["Анна"],"location":null}');

    const result = await interpretStoryOocPresence({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      oocDirective: 'мы с Анной ушли, остались вдвоём',
      location: 'Кухня',
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toEqual({ present: ['hero', 'anna'], location: null });
    expect(adapter.completeChat).toHaveBeenCalledTimes(1);
  });

  it('falls back to null when the model call fails (best-effort)', async () => {
    const adapter = {
      kind: 'mock',
      listModels: vi.fn(),
      completeChat: vi.fn(async () => {
        throw new Error('provider down');
      }),
      streamChat: vi.fn(),
    } as never as ProviderAdapter;

    const result = await interpretStoryOocPresence({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      oocDirective: 'остались одни',
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toBeNull();
  });
});

describe('mergeStoryPresenceOverrideIntoDelta', () => {
  const baseDelta: StoryMechanicsStateDelta = {
    version: 1,
    stats: [],
    flags: [],
    scene: { beats: [{ id: 'b-1-0', text: 'что-то случилось', turnIndex: 1 }] },
    debug: { mechanicsUsed: ['scene-extract-v2'], rationale: '' },
  };

  it('returns the delta unchanged when there is no override', () => {
    expect(mergeStoryPresenceOverrideIntoDelta(baseDelta, null)).toBe(baseDelta);
    expect(mergeStoryPresenceOverrideIntoDelta(null, null)).toBeNull();
  });

  it('builds a minimal delta when none existed but an override is present', () => {
    const result = mergeStoryPresenceOverrideIntoDelta(null, {
      present: ['hero', 'anna'],
      location: 'Лес',
    });

    expect(result).toEqual({
      version: 1,
      stats: [],
      flags: [],
      scene: { present: ['hero', 'anna'], location: 'Лес' },
      debug: { mechanicsUsed: ['ooc-presence'], rationale: '' },
    });
  });

  it('injects present into an existing delta and keeps its beats', () => {
    const result = mergeStoryPresenceOverrideIntoDelta(baseDelta, {
      present: ['hero', 'anna'],
      location: null,
    });

    expect(result?.scene?.present).toEqual(['hero', 'anna']);
    expect(result?.scene?.beats).toHaveLength(1);
  });

  it('does not overwrite a location the extract already set', () => {
    const withLocation: StoryMechanicsStateDelta = {
      ...baseDelta,
      scene: { ...baseDelta.scene, location: 'Берег' },
    };

    const result = mergeStoryPresenceOverrideIntoDelta(withLocation, {
      present: ['hero'],
      location: 'Лес',
    });

    // 9a уже выставил локацию из прозы — её не перетираем; present всё равно применяем.
    expect(result?.scene?.location).toBe('Берег');
    expect(result?.scene?.present).toEqual(['hero']);
  });

  it('Ф5 (G-A) п.3: an OOC override wins over an already-narrowed present from 9a-departures', () => {
    // Смоделирована композиция реального хода: buildStorySceneStateDelta (9a-departures) уже сузил
    // present этого же хода (Макс ушёл нарративно), но игрок этим же ходом дал OOC-директиву. Порядок
    // применения (см. story-runtime-narrator-response.ts updateStoryV2SceneStateSafely) вливает
    // 9a-сужение в дельту первым и только ПОТОМ накладывает mergeStoryPresenceOverrideIntoDelta — OOC
    // этого хода должен победить и полностью перезаписать present.
    const narrowedByDeparture: StoryMechanicsStateDelta = {
      ...baseDelta,
      scene: { ...baseDelta.scene, present: ['hero', 'anna'] }, // Макс уже вычеркнут 9a-departures
    };

    const result = mergeStoryPresenceOverrideIntoDelta(narrowedByDeparture, {
      present: ['hero'],
      location: null,
    });

    expect(result?.scene?.present).toEqual(['hero']);
  });
});
