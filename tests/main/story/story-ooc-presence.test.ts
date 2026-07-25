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
    expect(result).toEqual({ present: ['hero', 'anna'], location: null, concealed: null });
  });

  it('always re-includes the player even if the model omits them', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Макс'], location: null },
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toEqual({ present: ['hero', 'max'], location: null, concealed: null });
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
    ).toEqual({ present: PRESENT, location: 'Лес', concealed: null });
  });

  it('applies a location change alongside a presence change', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна'], location: 'Опушка леса' },
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result).toEqual({
      present: ['hero', 'anna'],
      location: 'Опушка леса',
      concealed: null,
    });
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
    expect(result).toEqual({
      present: ['hero', 'anna', 'sam'],
      location: null,
      concealed: null,
    });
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

    expect(result).toEqual({ present: ['hero', 'anna'], location: null, concealed: null });
  });

  it('draft.concealed === undefined никогда не трогает скрытость, даже если present поменялся', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна'], location: null, concealed: undefined },
      present: PRESENT,
      roster: ROSTER,
    });

    // Поле concealed вообще не пришло в черновике модели → concealed в override остаётся null.
    expect(result).toEqual({ present: ['hero', 'anna'], location: null, concealed: null });
  });

  it('резолвит новоназванного скрытого через ростер имён (currentConcealed пуст)', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна', 'Макс'], location: null, concealed: ['Макс'] },
      present: PRESENT,
      concealed: [],
      roster: ROSTER,
    });

    expect(result).toEqual({
      present: ['hero', 'anna', 'max'],
      location: null,
      concealed: ['max'],
    });
  });

  it('пустой draft.concealed при непустом currentConcealed — «все раскрыты», concealed: [] (не null)', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: undefined, location: null, concealed: [] },
      present: PRESENT,
      concealed: ['max'],
      roster: ROSTER,
    });

    // present опущен → состав не трогаем; concealed=[] резолвится в пустой набор → все раскрыты.
    expect(result?.concealed).toEqual([]);
    expect(result?.concealed).not.toBeNull();
    expect(result).toEqual({ present: PRESENT, location: null, concealed: [] });
  });

  it('no-op: ничего не изменилось (present/location/concealed) → вся override целиком null', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Артём', 'Анна', 'Макс'], location: null, concealed: ['Анна'] },
      present: PRESENT,
      concealed: ['anna'],
      roster: ROSTER,
    });

    // Анна была скрыта и остаётся скрытой (то же имя, тот же порядок) — concealedChanged=false;
    // present/location тоже не поменялись → возвращается null целиком, а не объект с concealed:null.
    expect(result).toBeNull();
  });

  it('no-op по concealed, но present поменялся — concealed остаётся null независимо от остального override', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна'], location: null, concealed: ['Анна'] },
      present: PRESENT,
      concealed: ['anna'],
      roster: ROSTER,
    });

    // Макс покинул сцену (present изменился) → override не null, но concealed-набор не менялся
    // (Анна как была единственной скрытой, так и осталась) → concealed: null независимо от present.
    expect(result).toEqual({ present: ['hero', 'anna'], location: null, concealed: null });
  });

  it('«ужимание до nextPresent»: названный скрытым, но покидающий сцену этим же ходом, выпадает из concealed', () => {
    const result = resolveStoryOocPresenceOverride({
      draft: { present: ['Анна'], location: null, concealed: ['Анна', 'Макс'] },
      present: PRESENT, // ['hero', 'anna', 'max']
      concealed: [],
      roster: ROSTER,
    });

    // Макс назван в concealed, но той же директивой исключён из present (не назван там) → скрытым
    // остаться не может, только те id, что выжили в nextPresent, попадают в concealed.
    expect(result).toEqual({
      present: ['hero', 'anna'],
      location: null,
      concealed: ['anna'],
    });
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

  it('parses the concealed key into a trimmed string array', () => {
    expect(parseStoryOocPresenceResponse('{"concealed":["Тихон"]}')).toEqual({
      present: undefined,
      location: null,
      concealed: ['Тихон'],
    });
  });

  it('accepts the hidden alias when concealed is absent', () => {
    expect(parseStoryOocPresenceResponse('{"hidden":["X"]}')).toEqual({
      present: undefined,
      location: null,
      concealed: ['X'],
    });
  });

  it('accepts the eavesdropping alias only when concealed and hidden are both absent', () => {
    expect(parseStoryOocPresenceResponse('{"eavesdropping":["X"]}')).toEqual({
      present: undefined,
      location: null,
      concealed: ['X'],
    });
  });

  it('prefers concealed over hidden/eavesdropping when several keys are present at once', () => {
    expect(
      parseStoryOocPresenceResponse('{"concealed":["A"],"hidden":["B"],"eavesdropping":["C"]}'),
    ).toEqual({ present: undefined, location: null, concealed: ['A'] });
  });

  it('leaves concealed undefined when none of the three keys are present', () => {
    expect(parseStoryOocPresenceResponse('{"present":["Анна"]}')).toEqual({
      present: ['Анна'],
      location: null,
      concealed: undefined,
    });
  });

  it('filters non-string/пустые/пробельные записи из concealed, обрезая пробелы у валидных', () => {
    expect(
      parseStoryOocPresenceResponse(
        '{"concealed":[" Тихон ", "", "   ", 42, null, "Марфа"]}',
      ),
    ).toEqual({ present: undefined, location: null, concealed: ['Тихон', 'Марфа'] });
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

    expect(result).toEqual({ present: ['hero', 'anna'], location: null, concealed: null });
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

  it('гейт: директива без лексики скрытности НЕ даёт модели тихо раскрыть уже скрытого', async () => {
    // Макс сейчас скрыт. Директива мирная и про Макса ни слова — но модель (локалка, ленится)
    // всё равно вернула "concealed": []. Без гейта это бы молча раскрыло Макса.
    const adapter = stubAdapter(
      '{"present":["Артём","Анна","Макс"],"location":"Кухня","concealed":[]}',
    );

    const result = await interpretStoryOocPresence({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      oocDirective: 'Артём открывает окно',
      present: PRESENT,
      concealed: ['max'],
      roster: ROSTER,
    });

    // Локация всё равно применяется (директива её меняла) — override не null целиком,
    // но concealed гейт стёр обратно в undefined → в финальном override concealed: null.
    expect(result?.location).toBe('Кухня');
    expect(result?.concealed).toBeNull();
  });

  it('гейт: директива без лексики, но называющая скрытого по имени, пропускает изменение concealed', async () => {
    // Макс сейчас скрыт и назван в директиве прямым текстом («отходит от бочек» — без глаголов
    // из лексического гейта) → это узкая лазейка «назвали скрытого по имени».
    const adapter = stubAdapter(
      '{"present":["Артём","Анна","Макс"],"location":null,"concealed":[]}',
    );

    const result = await interpretStoryOocPresence({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      oocDirective: 'Макс отходит от бочек',
      present: PRESENT,
      concealed: ['max'],
      roster: ROSTER,
    });

    // Ответ модели (Макс больше не скрыт) честно долетает до итогового override.
    expect(result?.concealed).toEqual([]);
  });

  it('гейт: директива с лексикой скрытности пропускает concealed модели независимо от упоминания по имени', async () => {
    // Никто ещё не скрыт (concealed не передан). Директива про Анну содержит лексику гейта
    // («прячется») — этого достаточно, проверка «назван ли уже скрытый по имени» даже не нужна.
    const adapter = stubAdapter(
      '{"present":["Артём","Анна","Макс"],"location":null,"concealed":["Анна"]}',
    );

    const result = await interpretStoryOocPresence({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      oocDirective: 'Анна прячется в шкафу',
      present: PRESENT,
      roster: ROSTER,
    });

    expect(result?.concealed).toEqual(['anna']);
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

  it('scene awareness (D18): a present already narrowed by 9a-departures is NOT clobbered by the override', () => {
    // Ревизия семантики Ф5 (G-A) п.3 по аудиту осознания сцены: OOC-override применяется к shared
    // ПЕРЕД ходом (все стадии, включая 9a, играли post-override составом), поэтому present-дельта
    // экстракта уже учитывает авторскую команду. Повторный full-replace поверх сужения возвращал бы
    // в кадр персонажа, нарративно ушедшего В ЭТОМ ЖЕ ходу, при живом «character-left» в журнале.
    // present экстракта (['hero','anna']) построен поверх post-override shared этого же хода;
    // override.present (['hero']) — более ранний кадр того же хода и не должен его затирать.
    const narrowedByDeparture: StoryMechanicsStateDelta = {
      ...baseDelta,
      scene: { ...baseDelta.scene, present: ['hero', 'anna'] },
    };

    const result = mergeStoryPresenceOverrideIntoDelta(narrowedByDeparture, {
      present: ['hero'],
      location: null,
    });

    // Сужение/расширение экстракта — последнее слово хода (построено на post-override состоянии).
    expect(result?.scene?.present).toEqual(['hero', 'anna']);
  });

  it('applies the override present when the extract did not touch present at all', () => {
    const result = mergeStoryPresenceOverrideIntoDelta(baseDelta, {
      present: ['hero'],
      location: null,
    });

    expect(result?.scene?.present).toEqual(['hero']);
  });

  it('строит свежую минимальную дельту с concealedPresent, когда дельты не было вовсе', () => {
    const result = mergeStoryPresenceOverrideIntoDelta(null, {
      present: ['x'],
      location: null,
      concealed: ['x'],
    });

    expect(result).toEqual({
      version: 1,
      stats: [],
      flags: [],
      scene: { present: ['x'], concealedPresent: ['x'] },
      debug: { mechanicsUsed: ['ooc-presence'], rationale: '' },
    });
  });

  it('не перетирает concealedPresent, который уже выставил экстракт (база важнее override)', () => {
    const extractDelta: StoryMechanicsStateDelta = {
      version: 1,
      stats: [],
      flags: [],
      scene: { concealedPresent: ['y'] },
      debug: { mechanicsUsed: ['scene-extract-v2'], rationale: '' },
    };

    const result = mergeStoryPresenceOverrideIntoDelta(extractDelta, {
      present: ['x'],
      location: null,
      concealed: ['x'],
    });

    // 9a уже посчитал скрытых по прозе этого хода — override его не перетирает, база побеждает.
    expect(result?.scene?.concealedPresent).toEqual(['y']);
  });

  it('override.concealed === null никогда не добавляет concealedPresent, даже если present/location применились', () => {
    const result = mergeStoryPresenceOverrideIntoDelta(baseDelta, {
      present: ['hero'],
      location: 'Лес',
      concealed: null,
    });

    expect(result?.scene?.present).toEqual(['hero']);
    expect(result?.scene?.location).toBe('Лес');
    expect(result?.scene).not.toHaveProperty('concealedPresent');
  });
});
