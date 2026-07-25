import { describe, expect, it } from 'vitest';
import type {
  StorySceneMemory,
  StorySceneSharedMemory,
  StoryScenePrivateMemory,
} from '@shared/story-scene-memory';
import type { StorySubjectiveState } from '@shared/story-subjective';
import {
  buildStoryConcealedMentionMatcher,
  concealStorySceneSharedMemoryForOpenNpc,
  selectNonSensitivePrivateMemory,
  selectStoryDedicatedNpcSceneView,
  selectStoryPlannerSceneView,
  selectStorySharedNpcSceneView,
  selectStoryWriterSceneView,
  toStoryNpcPublicOutput,
  toStoryPublicPlayerStimulus,
} from '@shared/story-turn-firewall';

const PRIVATE_SENTINEL = 'ПРИВАТ-СЕКРЕТ';

describe('player public stimulus (firewall)', () => {
  it('drops the private (Я:) self-report and keeps visible action + OOC', () => {
    const stimulus = toStoryPublicPlayerStimulus({
      rawInput: 'я улыбаюсь (Я: на самом деле боюсь) (OOC: ускорь сцену)',
      playerAction: 'я улыбаюсь',
      playerSelfReport: 'на самом деле боюсь',
      oocDirective: 'ускорь сцену',
      privateAsides: [],
    });

    expect(stimulus).toEqual({ visibleAction: 'я улыбаюсь', oocDirective: 'ускорь сцену' });
    expect(JSON.stringify(stimulus)).not.toContain('боюсь');
  });
});

describe('npc public output projection (firewall)', () => {
  it('emits strictly entityId/action/line/visibleEmotion and normalizes blanks to null', () => {
    const output = toStoryNpcPublicOutput({
      entityId: 'anna',
      action: '   ',
      line: 'Я тебя помню.',
      visibleEmotion: null,
    });

    expect(output).toEqual({
      entityId: 'anna',
      action: null,
      line: 'Я тебя помню.',
      visibleEmotion: null,
    });
    expect(Object.keys(output).sort()).toEqual(['action', 'entityId', 'line', 'visibleEmotion']);
  });
});

describe('non-sensitive private projection (shared npc call)', () => {
  it('keeps perception + relationships, strips deep psyche and goals', () => {
    const stripped = selectNonSensitivePrivateMemory(privateMemory('anna'));

    expect(stripped.perceptionLog.length).toBeGreaterThan(0);
    expect(stripped.relationshipDeltas.length).toBeGreaterThan(0);
    expect(stripped.psyche).toEqual([]);
    expect(stripped.goals).toEqual([]);
    expect(JSON.stringify(stripped)).not.toContain(PRIVATE_SENTINEL);
  });
});

describe('scene-memory slices keep the firewall', () => {
  const memory = sceneMemory();

  it('writer view exposes only the shared layer and never private content', () => {
    const view = selectStoryWriterSceneView(memory.shared);

    expect(view).toEqual({ shared: memory.shared });
    expect(JSON.stringify(view)).not.toContain(PRIVATE_SENTINEL);
  });

  it('planner view exposes only open questions + recent beats, no private', () => {
    const view = selectStoryPlannerSceneView(memory.shared);

    expect(view.openQuestions.every((question) => question.status === 'open')).toBe(true);
    expect(view.present).toEqual(['anna', 'max']);
    expect(JSON.stringify(view)).not.toContain(PRIVATE_SENTINEL);
  });

  it('dedicated npc view carries the full private layer (isolated)', () => {
    const view = selectStoryDedicatedNpcSceneView(memory, 'anna');

    expect(view).not.toBeNull();
    expect(view?.self.psyche.length).toBeGreaterThan(0);
    // Live scene goals are private to the holder and reach only the dedicated (isolated) view.
    expect(view?.self.goals.length).toBeGreaterThan(0);
    expect(JSON.stringify(view)).toContain(PRIVATE_SENTINEL);
  });

  it('shared npc view strips the deep private of the NPC itself', () => {
    const view = selectStorySharedNpcSceneView(memory, 'anna');

    expect(view).not.toBeNull();
    expect(view?.self.psyche).toEqual([]);
    expect(JSON.stringify(view)).not.toContain(PRIVATE_SENTINEL);
  });

  it('returns null for an entity without a private layer', () => {
    expect(selectStoryDedicatedNpcSceneView(memory, 'ghost')).toBeNull();
    expect(selectStorySharedNpcSceneView(memory, 'ghost')).toBeNull();
  });
});

describe('concealStorySceneSharedMemoryForOpenNpc (hidden presence / подслушивание)', () => {
  it('is a no-op and returns the identical shared reference when concealedEntityIds is empty', () => {
    const shared = concealableSharedMemory();

    const result = concealStorySceneSharedMemoryForOpenNpc({
      shared,
      concealedEntityIds: [],
      concealedNames: ['Тихон'],
    });

    expect(result).toBe(shared);
  });

  it('prunes present/positions/conditions of the concealed id and always zeroes concealedPresent in the output', () => {
    const shared = concealableSharedMemory();

    const result = concealStorySceneSharedMemoryForOpenNpc({
      shared,
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(result.present).toEqual(['anna', 'max']);
    expect(result.positions.map((entry) => entry.entityId)).toEqual(['anna']);
    expect(result.conditions).toEqual({ anna: shared.conditions.anna });
    expect(result.conditions).not.toHaveProperty('tikhon');
    // Выход для ОТКРЫТОГО потребителя всегда несёт пустой concealedPresent — независимо от входа
    // (сам факт «кто-то скрыт» не должен светиться в срезе того, от кого его прячут).
    expect(result.concealedPresent).toEqual([]);
  });

  it('drops a beat that mentions the concealed name, keeps an unrelated beat', () => {
    const shared = concealableSharedMemory({
      beats: [
        { id: 'b1', text: 'Анна вошла на кухню', turnIndex: 0 },
        { id: 'b2', text: 'Тихон затаился за бочками', turnIndex: 1 },
      ],
    });

    const result = concealStorySceneSharedMemoryForOpenNpc({
      shared,
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(result.beats.map((entry) => entry.id)).toEqual(['b1']);
  });

  it('drops an open question that mentions the concealed name, keeps an unrelated one', () => {
    const shared = concealableSharedMemory({
      openQuestions: [
        { id: 'note', text: 'кто оставил записку?', status: 'open' },
        { id: 'tikhon-hidden', text: 'где прячется Тихон?', status: 'open' },
      ],
    });

    const result = concealStorySceneSharedMemoryForOpenNpc({
      shared,
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(result.openQuestions.map((entry) => entry.id)).toEqual(['note']);
  });

  it('nulls currentThread when it mentions the concealed name, passes it through otherwise (incl. already-null)', () => {
    const mentioning = concealStorySceneSharedMemoryForOpenNpc({
      shared: concealableSharedMemory({ currentThread: 'где прячется Тихон' }),
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(mentioning.currentThread).toBeNull();

    const unrelated = concealStorySceneSharedMemoryForOpenNpc({
      shared: concealableSharedMemory({ currentThread: 'кто оставил записку' }),
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(unrelated.currentThread).toBe('кто оставил записку');

    const alreadyNull = concealStorySceneSharedMemoryForOpenNpc({
      shared: concealableSharedMemory({ currentThread: null }),
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(alreadyNull.currentThread).toBeNull();
  });

  it('scrubs sceneChanges entries mentioning the concealed name when sceneChanges is defined', () => {
    const shared = concealableSharedMemory({
      sceneChanges: [
        {
          turnIndex: 1,
          kind: 'character-concealed',
          detail: 'Тихон спрятался за бочками',
          entityId: 'tikhon',
        },
        { turnIndex: 0, kind: 'character-added', detail: 'Анна присоединилась к сцене', entityId: 'anna' },
      ],
    });

    const result = concealStorySceneSharedMemoryForOpenNpc({
      shared,
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(result.sceneChanges?.map((entry) => entry.detail)).toEqual(['Анна присоединилась к сцене']);
  });

  it('omits the sceneChanges key entirely when it was undefined on the input', () => {
    const shared = concealableSharedMemory();

    expect(shared.sceneChanges).toBeUndefined();

    const result = concealStorySceneSharedMemoryForOpenNpc({
      shared,
      concealedEntityIds: ['tikhon'],
      concealedNames: ['Тихон'],
    });

    expect(result).not.toHaveProperty('sceneChanges');
  });
});

describe('buildStoryConcealedMentionMatcher', () => {
  it('normalizes case and ё/е before matching, in both directions', () => {
    const matcherYo = buildStoryConcealedMentionMatcher(['Алёна']);

    // ё в имени, обычная «е» в тексте — должно совпасть.
    expect(matcherYo('здесь была Алена')).toBe(true);
    // ё в имени, ё + другой регистр в тексте — тоже совпадает.
    expect(matcherYo('ЗДЕСЬ БЫЛА АЛЁНА')).toBe(true);

    const matcherYe = buildStoryConcealedMentionMatcher(['Семен']);

    // обычная «е» в имени, ё в тексте — обратное направление тоже должно совпасть.
    expect(matcherYe('здесь был Сёмен')).toBe(true);
  });

  it('drops a name shorter than 2 chars after normalization, even if that literal char is in the text', () => {
    const matcher = buildStoryConcealedMentionMatcher(['Я', 'Э']);

    expect(matcher('Я стою у двери, Э!')).toBe(false);
  });

  it('always returns false when the names list is empty', () => {
    const matcher = buildStoryConcealedMentionMatcher([]);

    expect(matcher('')).toBe(false);
    expect(matcher('Тихон затаился за бочками')).toBe(false);
  });

  it('ловит склонения имени через токен-стемы (живой лик beatHint 2026-07-25)', () => {
    const matcher = buildStoryConcealedMentionMatcher(['Тимофей Ковач']);

    // Родительный падеж первого имени — полная форма «Тимофей Ковач» здесь не подстрока.
    expect(matcher('…что спровоцирует скрытое наблюдение Тимофея.')).toBe(true);
    // Склонение фамилии отдельно от имени.
    expect(matcher('бросил взгляд в сторону Ковача')).toBe(true);
    // Короткое имя (4 буквы) — стем без последнего символа ловит «Лики/Ликой».
    const short = buildStoryConcealedMentionMatcher(['Лика']);
    expect(short('вопрос повис из-за Лики')).toBe(true);
    // Текст без упоминаний скрытого — не матчится.
    expect(matcher('Марта переставляет кружки за стойкой')).toBe(false);
  });
});

// Расширенная shared-память с скрытым (Тихон) для сценариев скрытого присутствия. Отдельно от
// sharedMemory() выше, т.к. concealStorySceneSharedMemoryForOpenNpc трогает conditions/sceneChanges,
// которых нет в базовом хелпере. sceneChanges намеренно НЕ задан по умолчанию — так по умолчанию
// покрыт случай «input.sceneChanges === undefined», а тесты, которым он нужен, передают override.
function concealableSharedMemory(
  overrides: Partial<StorySceneSharedMemory> = {},
): StorySceneSharedMemory {
  return {
    location: 'Кухня',
    timeBlock: 'вечер',
    present: ['anna', 'max', 'tikhon'],
    concealedPresent: ['tikhon'],
    currentThread: 'кто оставил записку',
    tone: 'напряжённый',
    tempo: 'размеренный',
    objectStates: [],
    positions: [
      { entityId: 'anna', pose: 'у плиты' },
      { entityId: 'tikhon', pose: 'затаился за бочками' },
    ],
    openQuestions: [
      { id: 'note', text: 'кто оставил записку?', status: 'open' },
      { id: 'tikhon-hidden', text: 'где прячется Тихон?', status: 'open' },
    ],
    beats: [
      { id: 'b1', text: 'Анна вошла на кухню', turnIndex: 0 },
      { id: 'b2', text: 'Тихон затаился за бочками', turnIndex: 1 },
    ],
    conditions: {
      anna: [{ tag: 'встревожена', since: 0 }],
      tikhon: [{ tag: 'напряжён', since: 1 }],
    },
    ...overrides,
  };
}

function sceneMemory(): StorySceneMemory {
  return {
    shared: sharedMemory(),
    private: { anna: privateMemory('anna') },
  };
}

function sharedMemory(): StorySceneSharedMemory {
  return {
    location: 'Кухня',
    timeBlock: 'утро',
    present: ['anna', 'max'],
    currentThread: 'кто оставил записку',
    tone: 'тёплый',
    tempo: 'размеренный',
    objectStates: [{ id: 'door', label: 'дверь', state: 'закрыта' }],
    positions: [{ entityId: 'anna', pose: 'у плиты' }],
    openQuestions: [
      { id: 'note', text: 'кто оставил записку?', status: 'open' },
      { id: 'past', text: 'почему расстались?', status: 'resolved' },
    ],
    beats: [{ id: 'b1', text: 'Анна вошла на кухню', turnIndex: 0 }],
  };
}

function privateMemory(entityId: string): StoryScenePrivateMemory {
  return {
    entityId,
    perceptionLog: [{ turnIndex: 0, text: 'Макс выглядит уставшим' }],
    psyche: [subjectiveState(entityId)],
    goals: [`${PRIVATE_SENTINEL}: вернуть доверие Макса`],
    relationshipDeltas: ['теплее к Максу на 1'],
  };
}

function subjectiveState(holderEntityId: string): StorySubjectiveState {
  return {
    id: `${holderEntityId}-thought`,
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId,
    targetEntityId: 'max',
    kind: 'currentThought',
    stateKey: 'default',
    value: {
      summary: `${PRIVATE_SENTINEL}: я всё ещё его люблю`,
      evidence: [],
      confidence: 0.7,
      polarity: 0.5,
      band: null,
      details: {},
    },
    sourceMessageId: null,
    source: 'extractor',
    createdAt: '2026-06-17T08:00:00.000Z',
    updatedAt: '2026-06-17T08:00:00.000Z',
  };
}
