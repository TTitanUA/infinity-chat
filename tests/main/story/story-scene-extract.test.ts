// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import {
  buildStorySceneStateDelta,
  extractStorySceneState,
  parseStorySceneExtraction,
  type StorySceneExtractionDraft,
} from '@main/story/story-scene-extract';
import type { StorySceneSharedMemory } from '@shared/story-scene-memory';
import type { StoryPublicPlayerStimulus } from '@shared/story-turn-firewall';
import {
  applyStoryMechanicsDelta,
  storyMechanicsStateDeltaSchema,
  storyMechanicsStateSchema,
  type StoryMechanicsState,
} from '@shared/story-state';

const SHARED: StorySceneSharedMemory = {
  location: 'Кухня',
  timeBlock: 'утро',
  present: ['anna', 'max'],
  currentThread: null,
  tone: null,
  tempo: null,
  objectStates: [],
  positions: [],
  openQuestions: [{ id: 'q-old', text: 'Кто оставил записку?', status: 'open' }],
  beats: [{ id: 'b-0-0', text: 'Макс вошёл на кухню.', turnIndex: 0 }],
  conditions: {},
};

const STIMULUS: StoryPublicPlayerStimulus = { visibleAction: 'спрашиваю Анну', oocDirective: '' };
const ENTITY_LABELS = new Map([
  ['anna', 'Анна'],
  ['max', 'Макс'],
]);

const EMPTY_DRAFT: StorySceneExtractionDraft = {
  location: null,
  timeBlock: null,
  currentThread: null,
  beats: [],
  newQuestions: [],
  resolvedQuestionIds: [],
  positions: [],
  objectStates: [],
  conditions: [],
  goals: [],
  departures: [],
  arrivals: [],
  conceals: [],
  reveals: [],
};

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? 'junk',
      finishReason: 'stop',
    }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

describe('parseStorySceneExtraction', () => {
  it('parses a clean payload and ignores extra keys', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({
        location: 'Сад',
        timeBlock: 'вечер',
        currentThread: 'разговор о записке',
        beats: ['Анна призналась, что записку оставила она.'],
        newQuestions: ['Зачем Анна это сделала?'],
        resolvedQuestionIds: ['q-old'],
        positions: [{ who: 'Анна', where: 'у окна', pose: 'стоит' }],
        objectStates: [{ label: 'окно', state: 'открыто' }],
        rationale: 'should be ignored',
      }),
    );

    expect(draft).not.toBeNull();
    expect(draft?.location).toBe('Сад');
    expect(draft?.beats).toEqual(['Анна призналась, что записку оставила она.']);
    expect(draft?.resolvedQuestionIds).toEqual(['q-old']);
    expect(draft?.positions).toEqual([{ who: 'Анна', pose: 'стоит', anchor: null, outfit: null }]);
    expect(draft?.objectStates).toEqual([{ label: 'окно', state: 'открыто' }]);
  });

  it('returns null when there is no JSON object', () => {
    expect(parseStorySceneExtraction('не json вовсе')).toBeNull();
  });

  it('drops malformed array elements instead of failing the whole parse', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({
        beats: ['ок', 42, '', null],
        positions: [{ who: 'Анна' }, { pose: 'без имени' }, { who: 'Макс', where: 'у двери' }],
        objectStates: [{ label: 'дверь' }, { label: 'дверь', state: 'заперта' }],
      }),
    );

    expect(draft?.beats).toEqual(['ок']);
    // `who` без единого слота отброшен, слот без `who` отброшен; устаревший `where` подхвачен как поза.
    expect(draft?.positions).toEqual([{ who: 'Макс', pose: 'у двери', anchor: null, outfit: null }]);
    expect(draft?.objectStates).toEqual([{ label: 'дверь', state: 'заперта' }]);
  });

  it('accepts key aliases (openQuestions, resolvedQuestions)', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({ openQuestions: ['Новый вопрос?'], resolvedQuestions: ['q-old'] }),
    );

    expect(draft?.newQuestions).toEqual(['Новый вопрос?']);
    expect(draft?.resolvedQuestionIds).toEqual(['q-old']);
  });

  it('parses conditions with op normalization (default add, clear synonyms)', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({
        conditions: [
          { who: 'Анна', tag: 'отравлена', severity: 'тяжёлое' },
          { who: 'Макс', op: 'снять', tag: 'испуган' },
          { who: 'Макс', action: 'cure', condition: 'ранен' },
          { tag: 'без имени' },
        ],
      }),
    );

    expect(draft?.conditions).toEqual([
      { who: 'Анна', op: 'add', tag: 'отравлена', severity: 'тяжёлое', note: null, visible: null },
      { who: 'Макс', op: 'clear', tag: 'испуган', severity: null, note: null, visible: null },
      { who: 'Макс', op: 'clear', tag: 'ранен', severity: null, note: null, visible: null },
    ]);
  });

  it('parses condition visibility from an explicit boolean (true/false/junk → null)', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({
        conditions: [
          { who: 'Анна', tag: 'ранена', visible: true },
          { who: 'Макс', tag: 'тупая боль', visible: false },
          { who: 'Макс', tag: 'мокрый', visible: 'кто знает' },
        ],
      }),
    );

    expect(draft?.conditions).toEqual([
      { who: 'Анна', op: 'add', tag: 'ранена', severity: null, note: null, visible: true },
      { who: 'Макс', op: 'add', tag: 'тупая боль', severity: null, note: null, visible: false },
      { who: 'Макс', op: 'add', tag: 'мокрый', severity: null, note: null, visible: null },
    ]);
  });

  it('Ф5 (G-A): parses departures tolerant of plain strings, object aliases and junk entries', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({
        departures: [
          'Тимофей',
          { who: 'Макс', reason: 'уехал в город' },
          { name: 'Анна', note: 'вышла' },
          { entity: 'без причины' },
          { reason: 'без имени' },
          42,
          null,
        ],
      }),
    );

    expect(draft?.departures).toEqual([
      { who: 'Тимофей', reason: null },
      { who: 'Макс', reason: 'уехал в город' },
      { who: 'Анна', reason: 'вышла' },
      { who: 'без причины', reason: null },
    ]);
  });

  it('parses goals with op normalization (default add, close synonyms, key aliases)', () => {
    const draft = parseStorySceneExtraction(
      JSON.stringify({
        goals: [
          { who: 'Анна', text: 'увести игрока из бара' },
          { who: 'Макс', op: 'достигнуто', goal: 'найти записку' },
          { who: 'Макс', op: 'add', objective: 'разговорить Анну' },
          { who: 'Анна' },
        ],
      }),
    );

    expect(draft?.goals).toEqual([
      { who: 'Анна', op: 'add', text: 'увести игрока из бара' },
      { who: 'Макс', op: 'close', text: 'найти записку' },
      { who: 'Макс', op: 'add', text: 'разговорить Анну' },
    ]);
  });
});

describe('buildStorySceneStateDelta', () => {
  it('appends new beats with turn-indexed ids and dedupes against existing beats', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        beats: ['Макс вошёл на кухню.', 'Анна налила чай.'],
      },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    // The duplicate of the existing beat is dropped; only the fresh one survives.
    expect(delta?.scene?.beats).toEqual([{ id: 'b-1-1', text: 'Анна налила чай.', turnIndex: 1 }]);
  });

  it('opens new questions with stable ids and resolves existing ones by id', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        newQuestions: ['Зачем Анна это сделала?'],
        resolvedQuestionIds: ['q-old'],
      },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    const openQuestions = delta?.scene?.openQuestions ?? [];

    expect(openQuestions).toContainEqual({
      id: 'q-old',
      text: 'Кто оставил записку?',
      status: 'resolved',
    });
    const opened = openQuestions.find((entry) => entry.status === 'open');
    expect(opened?.text).toBe('Зачем Анна это сделала?');
    expect(opened?.id).toMatch(/^q-/u);
  });

  it('Ф5: attributes a new open question to the sole reactor whose line asked (has «?»)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, newQuestions: ['Куда делись деньги?'] },
      turnIndex: 1,
      npcPublicOutputs: [
        { entityId: 'max', action: null, line: 'Куда делись деньги?', visibleEmotion: null },
        { entityId: 'anna', action: 'пожимает плечами', line: null, visibleEmotion: null },
      ],
    });

    const opened = (delta?.scene?.openQuestions ?? []).find((entry) => entry.status === 'open');
    expect(opened?.askedByEntityId).toBe('max');
  });

  it('Ф5: does not attribute an asker when zero or multiple reactors asked', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, newQuestions: ['Что теперь будет?'] },
      turnIndex: 1,
      npcPublicOutputs: [
        { entityId: 'max', action: null, line: 'Куда делись деньги?', visibleEmotion: null },
        { entityId: 'anna', action: null, line: 'А кто их считал?', visibleEmotion: null },
      ],
    });

    const opened = (delta?.scene?.openQuestions ?? []).find((entry) => entry.status === 'open');
    expect(opened?.askedByEntityId).toBeUndefined();
  });

  it('Ф5: falls back to the sole reactor when nobody asked with «?» (ambient intrigue)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, newQuestions: ['Что скрывает Фенвик?'] },
      turnIndex: 1,
      npcPublicOutputs: [
        {
          entityId: 'max',
          action: 'требует показать варево',
          line: 'Давай уже, старый чернокнижник!',
          visibleEmotion: null,
        },
      ],
    });

    const opened = (delta?.scene?.openQuestions ?? []).find((entry) => entry.status === 'open');
    expect(opened?.askedByEntityId).toBe('max');
  });

  it('does not re-open a question whose text already exists as open', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, newQuestions: ['Кто оставил записку?'] },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    expect(delta).toBeNull();
  });

  it('tags a new question with the addressed character (deterministic name match)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, newQuestions: ['Что скрывает Макс?'] },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    const opened = (delta?.scene?.openQuestions ?? []).find((entry) => entry.status === 'open');

    expect(opened?.aboutEntityIds).toEqual(['max']);
  });

  it('leaves a question untagged (scene-wide) when no character is named', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, newQuestions: ['Что будет дальше с погодой?'] },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    const opened = (delta?.scene?.openQuestions ?? []).find((entry) => entry.status === 'open');

    expect(opened?.text).toBe('Что будет дальше с погодой?');
    expect(opened?.aboutEntityIds).toBeUndefined();
  });

  it('maps position names to entity ids and drops unknown names', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        positions: [
          { who: 'Анна', pose: 'стоит у окна' },
          { who: 'Незнакомец', pose: 'в дверях' },
        ],
      },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    expect(delta?.scene?.positions).toEqual([{ entityId: 'anna', pose: 'стоит у окна' }]);
  });

  it('poses v2: drops movements when the prose has no movement/clothing marker (lexical gate)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        positions: [{ who: 'Анна', pose: 'стоит', anchor: null, outfit: null }],
      },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
      narratorProse: 'Анна молча смотрела в чашку. Разговор не клеился.',
    });

    // Никто в прозе не двигался — «переразбор» позы отброшен целиком, дельты нет.
    expect(delta?.scene?.positions).toBeUndefined();
  });

  it('poses v2: applies slot-level movements when the prose carries a movement marker', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        positions: [
          { who: 'Анна', pose: null, anchor: 'у окна', outfit: null },
          { who: 'Макс', pose: null, anchor: null, outfit: 'накинутый плащ' },
        ],
      },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
      narratorProse: 'Анна встала и подошла к окну. Макс накинул плащ.',
    });

    // Только изменившиеся слоты — остальное сохранит по-слотовый merge.
    expect(delta?.scene?.positions).toEqual([
      { entityId: 'anna', anchor: 'у окна' },
      { entityId: 'max', outfit: 'накинутый плащ' },
    ]);
  });

  it('scene awareness: a narrative departure also clears the departed pose (positionClears)', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED, positions: [{ entityId: 'max', pose: 'у двери' }] },
      draft: {
        ...EMPTY_DRAFT,
        departures: [{ who: 'Макс', reason: 'ушёл в город' }],
      },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: 'Макс махнул рукой и ушёл в город.',
    });

    expect(delta?.scene?.present).toEqual(['anna']);
    expect(delta?.scene?.positionClears).toEqual(['max']);
  });

  describe('arrivals (scene awareness, Волна 2)', () => {
    const ROSTER = ['anna', 'max', 'tim'];
    const LABELS = new Map([...ENTITY_LABELS, ['tim', 'Тимофей']]);

    it('widens present for a roster character with an arrival marker in the prose', () => {
      const delta = buildStorySceneStateDelta({
        shared: SHARED,
        draft: { ...EMPTY_DRAFT, arrivals: [{ who: 'Тимофей', reason: 'вернулся с рынка' }] },
        turnIndex: 5,
        entityLabels: LABELS,
        narratorProse: 'Дверь скрипнула — Тимофей вернулся с рынка.',
        rosterEntityIds: ROSTER,
      });

      expect(delta?.scene?.present).toEqual(['anna', 'max', 'tim']);
      expect(delta?.scene?.sceneChanges).toEqual([
        {
          turnIndex: 5,
          kind: 'character-added',
          detail: 'Тимофей присоединяется к сцене (вернулся с рынка).',
          entityId: 'tim',
        },
      ]);
    });

    it('drops arrivals without a lexical arrival marker in the prose', () => {
      const delta = buildStorySceneStateDelta({
        shared: SHARED,
        draft: { ...EMPTY_DRAFT, arrivals: [{ who: 'Тимофей', reason: null }] },
        turnIndex: 5,
        entityLabels: LABELS,
        narratorProse: 'Разговор шёл о Тимофее, но его самого не было.',
        rosterEntityIds: ROSTER,
      });

      expect(delta?.scene?.present).toBeUndefined();
    });

    it('ignores arrival names outside the known roster (no strangers in present)', () => {
      const delta = buildStorySceneStateDelta({
        shared: SHARED,
        draft: { ...EMPTY_DRAFT, arrivals: [{ who: 'Незнакомец', reason: null }] },
        turnIndex: 5,
        entityLabels: LABELS,
        narratorProse: 'В зал вошёл незнакомец.',
        rosterEntityIds: ROSTER,
      });

      expect(delta?.scene?.present).toBeUndefined();
    });

    it('does not re-add a character who departed in the same turn (narrowing wins)', () => {
      const delta = buildStorySceneStateDelta({
        shared: SHARED,
        draft: {
          ...EMPTY_DRAFT,
          departures: [{ who: 'Макс', reason: null }],
          arrivals: [{ who: 'Макс', reason: null }],
        },
        turnIndex: 5,
        entityLabels: LABELS,
        // Проза несёт и маркер ухода, и маркер входа — сужение хода побеждает.
        narratorProse: 'Макс вышел, хлопнув дверью. Позже кто-то вошёл в зал.',
        rosterEntityIds: ROSTER,
      });

      expect(delta?.scene?.present).toEqual(['anna']);
    });
  });

  it('resolves a position by proper name, not a same-prefixed off-scene rule entity', () => {
    // Регресс на «бред»: персонаж Протагонист с ролью-label "Протагонист" и именем "Артём" стоит в
    // present; в кодексе есть Rule "Артем проходит путь трансформации…", который НЕ present. Имя из
    // прозы ("Артём") должно разрешиться в персонажа, а не в одноимённое правило.
    const present = ['prot', 'rule'];
    const labels = new Map([
      ['prot', 'Протагонист'],
      ['rule', 'Артем проходит путь трансформации от обиженного ребенка к взрослому через выбор'],
    ]);
    const names = new Map([['prot', 'Артём']]);

    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED, present },
      draft: {
        ...EMPTY_DRAFT,
        positions: [{ who: 'Артём', pose: 'стоит над Максом' }],
      },
      turnIndex: 1,
      entityLabels: labels,
      entityNames: names,
    });

    expect(delta?.scene?.positions).toEqual([{ entityId: 'prot', pose: 'стоит над Максом' }]);
  });

  it('collapses the same holder named by both role and proper name into one position', () => {
    // Модель часто называет одного персонажа и ролью ("Протагонист"), и именем ("Артём") в одном
    // ходе. Резолвер должен свести оба к одному entityId, а дедуп — оставить одну позицию.
    const present = ['prot', 'max'];
    const labels = new Map([
      ['prot', 'Протагонист'],
      ['max', 'Лидер компании'],
    ]);
    const names = new Map([
      ['prot', 'Артём'],
      ['max', 'Макс'],
    ]);

    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED, present },
      draft: {
        ...EMPTY_DRAFT,
        positions: [
          { who: 'Протагонист', pose: 'у речки' },
          { who: 'Артём', pose: 'стоит, смотрит сквозь Макса' },
        ],
      },
      turnIndex: 1,
      entityLabels: labels,
      entityNames: names,
    });

    // Первая запись побеждает (дедуп по entityId), фантомной второй позиции на правило не возникает.
    expect(delta?.scene?.positions).toEqual([{ entityId: 'prot', pose: 'у речки' }]);
  });

  it('derives stable object-state ids from the label', () => {
    const first = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, objectStates: [{ label: 'Окно', state: 'открыто' }] },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });
    const second = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, objectStates: [{ label: 'окно', state: 'закрыто' }] },
      turnIndex: 2,
      entityLabels: ENTITY_LABELS,
    });

    const firstId = first?.scene?.objectStates?.[0]?.id;
    const secondId = second?.scene?.objectStates?.[0]?.id;

    expect(firstId).toBeDefined();
    // Same label (case-insensitive) -> same id, so the state upserts instead of duplicating.
    expect(secondId).toBe(firstId);
  });

  it('sets location only when it changed', () => {
    expect(
      buildStorySceneStateDelta({
        shared: SHARED,
        draft: { ...EMPTY_DRAFT, location: 'Кухня' },
        turnIndex: 1,
      }),
    ).toBeNull();

    const moved = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, location: 'Сад' },
      turnIndex: 1,
    });

    expect(moved?.scene?.location).toBe('Сад');
  });

  it('returns null when nothing changed', () => {
    expect(
      buildStorySceneStateDelta({ shared: SHARED, draft: EMPTY_DRAFT, turnIndex: 1 }),
    ).toBeNull();
  });

  it('builds condition deltas, resolving names to ids and stamping since on add only', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        conditions: [
          { who: 'Анна', op: 'add', tag: 'отравлена', severity: 'тяжёлое', note: null },
          { who: 'Макс', op: 'clear', tag: 'испуган', severity: null, note: null },
          { who: 'Незнакомец', op: 'add', tag: 'ранен', severity: null, note: null },
        ],
      },
      turnIndex: 4,
      entityLabels: ENTITY_LABELS,
    });

    expect(delta?.scene?.conditionDeltas).toEqual([
      { entityId: 'anna', op: 'add', tag: 'отравлена', since: 4, severity: 'тяжёлое' },
      { entityId: 'max', op: 'clear', tag: 'испуган' },
    ]);
  });

  it('stamps condition visibility from an explicit boolean only (undefined/null → hidden by default)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        conditions: [
          { who: 'Анна', op: 'add', tag: 'ранена', severity: null, note: null, visible: true },
          { who: 'Макс', op: 'add', tag: 'тупая боль', severity: null, note: null, visible: false },
          { who: 'Макс', op: 'add', tag: 'мокрый', severity: null, note: null, visible: null },
        ],
      },
      turnIndex: 4,
      entityLabels: ENTITY_LABELS,
    });

    expect(delta?.scene?.conditionDeltas).toEqual([
      { entityId: 'anna', op: 'add', tag: 'ранена', since: 4, visibility: 'observable' },
      { entityId: 'max', op: 'add', tag: 'тупая боль', since: 4, visibility: 'internal' },
      { entityId: 'max', op: 'add', tag: 'мокрый', since: 4 },
    ]);
  });

  it('builds goal deltas with turn-indexed since on add and id-only on close', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        goals: [
          { who: 'Анна', op: 'add', text: 'увести игрока из бара' },
          { who: 'Макс', op: 'close', text: 'найти записку' },
          { who: 'Незнакомец', op: 'add', text: 'сбежать' },
        ],
      },
      turnIndex: 4,
      entityLabels: ENTITY_LABELS,
    });

    const goalDeltas = delta?.scene?.goalDeltas ?? [];

    // Unknown name dropped; Anna's add stamps since; Max's close carries id only.
    expect(goalDeltas).toHaveLength(2);
    const annaAdd = goalDeltas.find((entry) => entry.entityId === 'anna');
    expect(annaAdd).toMatchObject({ op: 'add', text: 'увести игрока из бара', since: 4 });
    expect(annaAdd?.id).toMatch(/^goal-/u);
    const maxClose = goalDeltas.find((entry) => entry.entityId === 'max');
    expect(maxClose).toMatchObject({ op: 'close' });
    expect(maxClose?.text).toBeUndefined();
    expect(maxClose?.since).toBeUndefined();
  });

  it('derives the same goal id from the same text so add then close target one goal', () => {
    const added = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, goals: [{ who: 'Анна', op: 'add', text: 'найти ключ' }] },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });
    const closed = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, goals: [{ who: 'Анна', op: 'close', text: 'найти ключ' }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
    });

    const addId = added?.scene?.goalDeltas?.[0]?.id;
    const closeId = closed?.scene?.goalDeltas?.[0]?.id;
    expect(addId).toBeDefined();
    expect(closeId).toBe(addId);

    // Apply add then close: the goal lands and is then removed.
    const afterAdd = applyStoryMechanicsDelta({ state: buildBaseState(), delta: added! });
    expect(afterAdd.state.scene.goals?.anna).toEqual([
      { id: addId, text: 'найти ключ', status: 'active', since: 1 },
    ]);
    const afterClose = applyStoryMechanicsDelta({ state: afterAdd.state, delta: closed! });
    expect(afterClose.state.scene.goals?.anna).toBeUndefined();
  });

  it('produces condition deltas the snapshot schema accepts and that survive apply', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        conditions: [{ who: 'Анна', op: 'add', tag: 'отравлена', severity: null, note: null }],
      },
      turnIndex: 2,
      entityLabels: ENTITY_LABELS,
    });

    expect(() => storyMechanicsStateDeltaSchema.parse(delta)).not.toThrow();

    const applied = applyStoryMechanicsDelta({ state: buildBaseState(), delta: delta! });
    expect(applied.state.scene.conditions?.anna).toEqual([{ tag: 'отравлена', since: 2 }]);
  });

  it('produces a delta the snapshot schema accepts and that accumulates beats', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        location: 'Сад',
        beats: ['Анна вышла в сад.'],
        newQuestions: ['Что в саду?'],
        resolvedQuestionIds: ['q-old'],
        positions: [{ who: 'Анна', pose: 'у клумбы' }],
        objectStates: [{ label: 'калитка', state: 'приоткрыта' }],
      },
      turnIndex: 1,
      entityLabels: ENTITY_LABELS,
    });

    expect(delta).not.toBeNull();
    expect(() => storyMechanicsStateDeltaSchema.parse(delta)).not.toThrow();

    const state = buildBaseState();
    const applied = applyStoryMechanicsDelta({ state, delta: delta! });

    // Prior beat is preserved, the new one appended.
    expect(applied.state.scene.beats?.map((beat) => beat.text)).toEqual([
      'Макс вошёл на кухню.',
      'Анна вышла в сад.',
    ]);
    expect(applied.state.scene.location).toBe('Сад');
    const resolved = applied.state.scene.openQuestions?.find((entry) => entry.id === 'q-old');
    expect(resolved?.status).toBe('resolved');
  });
});

describe('buildStorySceneStateDelta: departures (Ф5 G-A)', () => {
  const PROSE_WITH_MARKER = 'Макс вышел из кухни и не вернулся.';

  it('narrows present to a departed character when the prose carries a departure marker', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, departures: [{ who: 'Макс', reason: 'разозлился' }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: PROSE_WITH_MARKER,
    });

    expect(delta?.scene?.present).toEqual(['anna']);
  });

  it('logs a character-left sceneChanges entry with the reason', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, departures: [{ who: 'Макс', reason: 'разозлился' }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: PROSE_WITH_MARKER,
    });

    expect(delta?.scene?.sceneChanges).toEqual([
      {
        turnIndex: 3,
        kind: 'character-left',
        detail: 'Макс покидает сцену (разозлился).',
        entityId: 'max',
      },
    ]);
  });

  it('drops departures entirely when the prose has no lexical departure marker (conservative gate)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, departures: [{ who: 'Макс', reason: null }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: 'Макс молча смотрит в окно.',
    });

    expect(delta).toBeNull();
  });

  it('drops departures when no narratorProse is provided at all (gate defaults closed)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, departures: [{ who: 'Макс', reason: null }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
    });

    expect(delta).toBeNull();
  });

  it('drops an unrecognized departure name (no resolvable entity)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, departures: [{ who: 'Незнакомец', reason: null }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: PROSE_WITH_MARKER,
    });

    expect(delta).toBeNull();
  });

  it('never removes the player even when the departure names them', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        departures: [
          { who: 'Анна', reason: null },
          { who: 'Макс', reason: null },
        ],
      },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: 'Анна ушла, Макс тоже ушёл.',
      playerRoleEntityId: 'anna',
    });

    // Игрок (Анна) остаётся; уходит только Макс.
    expect(delta?.scene?.present).toEqual(['anna']);
    expect(delta?.scene?.sceneChanges?.map((entry) => entry.entityId)).toEqual(['max']);
  });

  it('never empties present below one character, even without an explicit player guard', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: {
        ...EMPTY_DRAFT,
        departures: [
          { who: 'Анна', reason: null },
          { who: 'Макс', reason: null },
        ],
      },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: 'Анна ушла, Макс тоже ушёл.',
    });

    // Both would depart and no playerRoleEntityId guard is set — the never-empty safety net wins and
    // departures are not applied at all (better an un-narrowed scene than a mute one).
    expect(delta).toBeNull();
  });

  it('produces a delta the snapshot schema accepts, narrows present and journals on apply', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED,
      draft: { ...EMPTY_DRAFT, departures: [{ who: 'Макс', reason: null }] },
      turnIndex: 3,
      entityLabels: ENTITY_LABELS,
      narratorProse: PROSE_WITH_MARKER,
    });

    expect(() => storyMechanicsStateDeltaSchema.parse(delta)).not.toThrow();

    const applied = applyStoryMechanicsDelta({ state: buildBaseState(), delta: delta! });
    expect(applied.state.scene.present).toEqual(['anna']);
    expect(applied.state.scene.sceneChanges?.[0]?.kind).toBe('character-left');
  });
});

describe('buildStorySceneStateDelta: скрытое присутствие (conceals/reveals)', () => {
  // Третий персонаж — Тихон, присутствует в сцене наравне с anna/max, но именно его прячут/находят.
  const PRESENT_WITH_TIKHON = ['anna', 'max', 'tikhon'];
  const LABELS_WITH_TIKHON = new Map([...ENTITY_LABELS, ['tikhon', 'Тихон']]);
  const SHARED_WITH_TIKHON: StorySceneSharedMemory = { ...SHARED, present: PRESENT_WITH_TIKHON };

  it('conceals a present character narratively when the prose carries a hiding marker', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED_WITH_TIKHON,
      draft: { ...EMPTY_DRAFT, conceals: [{ who: 'Тихон', reason: 'у бочек' }] },
      turnIndex: 5,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Тихон притаился за бочками, стараясь не дышать.',
    });

    expect(delta?.scene?.concealedPresent).toEqual(['tikhon']);
    expect(delta?.scene?.sceneChanges).toEqual([
      {
        turnIndex: 5,
        kind: 'character-concealed',
        detail: 'Тихон скрывается в сцене (у бочек).',
        entityId: 'tikhon',
      },
    ]);
  });

  it('does not conceal without a lexical hiding marker in the prose (gate closed)', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED_WITH_TIKHON,
      draft: { ...EMPTY_DRAFT, conceals: [{ who: 'Тихон', reason: 'у бочек' }] },
      turnIndex: 5,
      entityLabels: LABELS_WITH_TIKHON,
      // Проза упоминает и Тихона, и бочки, но без единого маркера укрытия.
      narratorProse: 'Тихон стоит у бочек и разговаривает с Анной.',
    });

    // Скрытость — единственное, что могло бы измениться в этом ходе; без гейта менять нечего.
    expect(delta).toBeNull();
  });

  it('ignores a conceal entry naming someone not currently present', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED, // Тихон в этой сцене вообще не present
      draft: { ...EMPTY_DRAFT, conceals: [{ who: 'Тихон', reason: null }] },
      turnIndex: 5,
      entityLabels: LABELS_WITH_TIKHON,
      // Гейт лексически пройден — но резолвить/применять всё равно нечего.
      narratorProse: 'Где-то Тихон притаился, но его тут не было.',
    });

    expect(delta).toBeNull();
  });

  it('deterministically reveals a concealed character without needing any lexical marker', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: EMPTY_DRAFT,
      turnIndex: 6,
      entityLabels: LABELS_WITH_TIKHON,
      // Ни единого слова из лексикона раскрытия — детерминированный канал гейт не проверяет.
      narratorProse: 'Все спокойно завтракают на кухне.',
      concealment: { concealedEntityIds: ['tikhon'], revealedEntityIds: ['tikhon'] },
    });

    expect(delta?.scene?.concealedPresent).toEqual([]);
    expect(delta?.scene?.sceneChanges).toEqual([
      {
        turnIndex: 6,
        kind: 'character-revealed',
        detail: 'Тихон обнаруживает себя — оказывается, всё это время был здесь.',
        entityId: 'tikhon',
      },
    ]);
  });

  it('is a no-op when the deterministic reveal id is not currently concealed', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: [] },
      draft: EMPTY_DRAFT,
      turnIndex: 6,
      entityLabels: LABELS_WITH_TIKHON,
      concealment: { concealedEntityIds: [], revealedEntityIds: ['tikhon'] },
    });

    expect(delta).toBeNull();
  });

  it('reveals a concealed character narratively when the prose carries a reveal marker', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: { ...EMPTY_DRAFT, reveals: [{ who: 'Тихон', reason: 'вышел на свет' }] },
      turnIndex: 7,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Гордей заметил тень за бочками — это оказался Тихон.',
    });

    expect(delta?.scene?.concealedPresent).toEqual([]);
    expect(delta?.scene?.sceneChanges).toEqual([
      {
        turnIndex: 7,
        kind: 'character-revealed',
        detail: 'Тихон обнаружен (вышел на свет) — оказывается, был здесь всё это время.',
        entityId: 'tikhon',
      },
    ]);
  });

  it('does not narratively reveal without a lexical reveal marker (stays concealed)', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: { ...EMPTY_DRAFT, reveals: [{ who: 'Тихон', reason: null }] },
      turnIndex: 7,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'На кухне тихо, только слышно дыхание.',
    });

    // Без гейта нечего менять относительно снапшота — Тихон остаётся скрытым неявно (дельты нет).
    expect(delta).toBeNull();
  });

  it('ignores a reveal entry naming someone present but not currently concealed', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: [] },
      draft: { ...EMPTY_DRAFT, reveals: [{ who: 'Тихон', reason: null }] },
      turnIndex: 7,
      entityLabels: LABELS_WITH_TIKHON,
      // Гейт пройден, но раскрывать нечего — Тихон и так не скрыт.
      narratorProse: 'Гордей заметил Тихона у бочек.',
    });

    expect(delta).toBeNull();
  });

  it('lets a same-turn deterministic reveal beat a same-turn narrative conceal for the same entity', () => {
    const delta = buildStorySceneStateDelta({
      shared: SHARED_WITH_TIKHON, // ничего не скрыто изначально
      draft: { ...EMPTY_DRAFT, conceals: [{ who: 'Тихон', reason: 'у бочек' }] },
      turnIndex: 8,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Тихон притаился за бочками.',
      // Пайплайн детерминированно раскрывает того же Тихона в этом же ходе (например, публично заговорил).
      concealment: { concealedEntityIds: [], revealedEntityIds: ['tikhon'] },
    });

    // Раскрытие (шаг 2) идёт после укрытия (шаг 1) и побеждает — итог: Тихон не скрыт.
    expect(delta?.scene?.concealedPresent).toEqual([]);
    expect(delta?.scene?.sceneChanges?.map((entry) => entry.kind)).toEqual([
      'character-concealed',
      'character-revealed',
    ]);
    expect(delta?.scene?.sceneChanges?.map((entry) => entry.entityId)).toEqual(['tikhon', 'tikhon']);
  });

  it('emits a delta with sceneChanges even when the final concealed set matches the stored snapshot', () => {
    // Тихон уже был скрыт по снапшоту прошлого хода. В этом ходе рабочая база (concealment.concealedEntityIds)
    // отличается от снапшота (Макс вместо Тихона) — например, OOC-канал уже что-то поменял этим же ходом.
    // В самом ходе: Тихон нарративно укрывается, а Макс — нарративно раскрывается. Итоговый набор
    // совпадает со старым снапшотом (['tikhon']), но событий-churn было два — дельта всё равно нужна.
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: {
        ...EMPTY_DRAFT,
        conceals: [{ who: 'Тихон', reason: null }],
        reveals: [{ who: 'Макс', reason: null }],
      },
      turnIndex: 9,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Тихон притаился за бочками, а Гордей заметил Макса у стойки.',
      concealment: { concealedEntityIds: ['max'], revealedEntityIds: [] },
    });

    expect(delta).not.toBeNull();
    // Итоговый concealedPresent численно и по составу совпал с уже сохранённым снапшотом ['tikhon']...
    expect(delta?.scene?.concealedPresent).toEqual(['tikhon']);
    // ...но дельта всё равно пришла, потому что в ходе была реальная churn-активность.
    expect(delta?.scene?.sceneChanges).toEqual([
      {
        turnIndex: 9,
        kind: 'character-concealed',
        detail: 'Тихон скрывается в сцене.',
        entityId: 'tikhon',
      },
      {
        turnIndex: 9,
        kind: 'character-revealed',
        detail: 'Макс обнаружен — оказывается, был здесь всё это время.',
        entityId: 'max',
      },
    ]);
  });

  it('uses the exact scene-change kind literals character-concealed / character-revealed', () => {
    const concealDelta = buildStorySceneStateDelta({
      shared: SHARED_WITH_TIKHON,
      draft: { ...EMPTY_DRAFT, conceals: [{ who: 'Тихон', reason: null }] },
      turnIndex: 10,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Тихон юркнул за бочки.',
    });

    expect(concealDelta?.scene?.sceneChanges?.[0]?.kind).toBe('character-concealed');

    const revealDelta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: EMPTY_DRAFT,
      turnIndex: 11,
      entityLabels: LABELS_WITH_TIKHON,
      concealment: { concealedEntityIds: ['tikhon'], revealedEntityIds: ['tikhon'] },
    });

    expect(revealDelta?.scene?.sceneChanges?.[0]?.kind).toBe('character-revealed');
  });

  it('falls back to shared.concealedPresent as the base when input.concealment is entirely omitted', () => {
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: { ...EMPTY_DRAFT, reveals: [{ who: 'Тихон', reason: null }] },
      turnIndex: 12,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Гордей обернулся и увидел Тихона за бочками.',
      // input.concealment намеренно не передан вовсе.
    });

    expect(delta?.scene?.concealedPresent).toEqual([]);
    expect(delta?.scene?.sceneChanges).toEqual([
      {
        turnIndex: 12,
        kind: 'character-revealed',
        detail: 'Тихон обнаружен — оказывается, был здесь всё это время.',
        entityId: 'tikhon',
      },
    ]);
  });

  it('excludes a concealed character who also departs this same turn from the resulting concealedPresent', () => {
    // Уход снимает персонажа из effectivePresent ДО того, как считается concealedPresent — свой же
    // билдер уже фильтрует по effectivePresent, отдельно от гигиены mergeStorySceneState (тестируется
    // в другом файле).
    const delta = buildStorySceneStateDelta({
      shared: { ...SHARED_WITH_TIKHON, concealedPresent: ['tikhon'] },
      draft: {
        ...EMPTY_DRAFT,
        departures: [{ who: 'Тихон', reason: 'выскользнул за дверь' }],
      },
      turnIndex: 13,
      entityLabels: LABELS_WITH_TIKHON,
      narratorProse: 'Тихон тихо вышел за дверь, пока остальные не смотрели.',
    });

    expect(delta?.scene?.present).toEqual(['anna', 'max']);
    expect(delta?.scene?.concealedPresent).toEqual([]);
    expect(delta?.scene?.sceneChanges?.map((entry) => entry.kind)).toEqual(['character-left']);
  });
});

describe('extractStorySceneState', () => {
  it('returns a draft and captures the trace on a valid JSON reply', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ beats: ['Что-то произошло.'], location: 'Сад' }),
    );
    let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;

    const result = await extractStorySceneState({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      shared: SHARED,
      stimulus: STIMULUS,
      npcPublicOutputs: [{ entityId: 'anna', action: null, line: 'Доброе утро.', visibleEmotion: null }],
      narratorProse: 'Анна улыбнулась и вышла в сад.',
      entityLabels: ENTITY_LABELS,
      goalsByEntityId: new Map([['anna', ['увести игрока в сад']]]),
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.draft.location).toBe('Сад');
      expect(result.draft.beats).toEqual(['Что-то произошло.']);
    }
    const trace = captured as { systemPrompt: string; userPrompt: string } | null;
    expect(trace?.systemPrompt).toContain('состояние сцены');
    expect(trace?.systemPrompt).toContain('goals');
    // The prompt shows the player action and NPC line by display name, plus the open question id.
    expect(trace?.userPrompt).toContain('Анна');
    expect(trace?.userPrompt).toContain('[q-old]');
    // Current goals are surfaced verbatim so the model can copy the text to close them.
    expect(trace?.userPrompt).toContain('увести игрока в сад');
  });

  it('fails after three attempts with no JSON object', async () => {
    const adapter = adapterReturning('нет', 'всё ещё нет', 'опять нет');

    const result = await extractStorySceneState({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      shared: SHARED,
      stimulus: STIMULUS,
      npcPublicOutputs: [],
      narratorProse: 'проза',
    });

    expect(result.ok).toBe(false);
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
  });
});

function buildBaseState(): StoryMechanicsState {
  return storyMechanicsStateSchema.parse({
    version: 1,
    stats: [],
    flags: {},
    scene: {
      location: 'Кухня',
      participants: ['anna', 'max'],
      timeBlock: 'утро',
      toneTags: [],
      objective: null,
      openQuestions: [{ id: 'q-old', text: 'Кто оставил записку?', status: 'open' }],
      beats: [{ id: 'b-0-0', text: 'Макс вошёл на кухню.', turnIndex: 0 }],
    },
  });
}
