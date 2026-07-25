// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStoryV2PerceptionDeltas,
  buildStoryV2PerceptionLogByEntityId,
  withStoryV2ConcealmentFallback,
  withStoryV2PerceptionDeltas,
  withStoryV2SpokeDeltas,
} from '@main/story/story-v2-perception-log';
import type { StoryNpcPrivateProposal } from '@shared/story-scene-memory';
import {
  MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN,
  type StoryMechanicsStateDelta,
} from '@shared/story-state';

describe('buildStoryV2PerceptionLogByEntityId (read-back)', () => {
  it('returns an empty map when the snapshot has no perception log', () => {
    expect(buildStoryV2PerceptionLogByEntityId(['anna'], undefined).size).toBe(0);
  });

  it('lifts only AI-personal windows and copies their entries', () => {
    const log = {
      anna: [{ turnIndex: 0, text: 'Макс нервничает.' }],
      max: [{ turnIndex: 0, text: 'Игнорируется — Макс не агент.' }],
      ghost: [],
    };

    const byEntityId = buildStoryV2PerceptionLogByEntityId(['anna', 'ghost'], log);

    expect([...byEntityId.keys()]).toEqual(['anna']);
    expect(byEntityId.get('anna')).toEqual([{ turnIndex: 0, text: 'Макс нервничает.' }]);
    // Skips the present-but-empty window and the non-agent persona.
    expect(byEntityId.has('ghost')).toBe(false);
    expect(byEntityId.has('max')).toBe(false);
  });
});

describe('buildStoryV2PerceptionDeltas (write-back)', () => {
  it('stamps the turn index and keeps observations per holder', () => {
    const deltas = buildStoryV2PerceptionDeltas(
      [
        proposal('anna', ['Макс смотрит на дверь.', '  ', 'Макс сжал кулаки.']),
        proposal('boris', ['Анна побледнела.']),
      ],
      4,
    );

    expect(deltas).toEqual([
      { entityId: 'anna', turnIndex: 4, text: 'Макс смотрит на дверь.' },
      { entityId: 'anna', turnIndex: 4, text: 'Макс сжал кулаки.' },
      { entityId: 'boris', turnIndex: 4, text: 'Анна побледнела.' },
    ]);
  });

  it('caps each holder to MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN fresh observations', () => {
    const many = Array.from({ length: MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN + 3 }, (_, index) => `n${index}`);

    const deltas = buildStoryV2PerceptionDeltas([proposal('anna', many)], 1);

    expect(deltas).toHaveLength(MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN);
    expect(deltas.every((delta) => delta.entityId === 'anna')).toBe(true);
  });

  it('falls back to turn index 0 for a non-finite or negative turn index', () => {
    expect(buildStoryV2PerceptionDeltas([proposal('anna', ['x'])], -3)[0]?.turnIndex).toBe(0);
    expect(buildStoryV2PerceptionDeltas([proposal('anna', ['x'])], Number.NaN)[0]?.turnIndex).toBe(0);
  });
});

describe('withStoryV2PerceptionDeltas (fold into scene delta)', () => {
  const perception = [{ entityId: 'anna', turnIndex: 2, text: 'Макс ушёл.' }];

  it('returns the scene delta untouched when there are no observations', () => {
    const sceneDelta = sceneOnlyDelta();
    expect(withStoryV2PerceptionDeltas(sceneDelta, [])).toBe(sceneDelta);
  });

  it('builds a minimal perception-only delta when the LLM scene extract was empty', () => {
    const delta = withStoryV2PerceptionDeltas(null, perception);

    expect(delta).toEqual({
      version: 1,
      stats: [],
      flags: [],
      scene: { perceptionDeltas: perception },
      debug: { mechanicsUsed: ['scene-perception-v2'], rationale: '' },
    });
  });

  it('folds observations into an existing scene delta without dropping other fields', () => {
    const delta = withStoryV2PerceptionDeltas(sceneOnlyDelta(), perception);

    expect(delta?.scene).toEqual({
      currentThread: 'Спор о наследстве.',
      perceptionDeltas: perception,
    });
  });
});

describe('withStoryV2ConcealmentFallback (скрытое присутствие: fallback-раскрытие при фейле 9a-экстракта)', () => {
  const labels: Record<string, string> = { anna: 'Анна', boris: 'Борис', vera: 'Вера' };
  const labelOf = (entityId: string): string => labels[entityId] ?? entityId;

  it('concealment === null — отдаёт sceneDelta как есть (без фолбэка не во что вкладывать)', () => {
    const sceneDelta = sceneOnlyDelta();
    expect(withStoryV2ConcealmentFallback(sceneDelta, null, 3, labelOf)).toBe(sceneDelta);
  });

  it('revealedEntityIds пуст — короткое замыкание держится, даже если concealedEntityIds непуст и sceneDelta === null', () => {
    const sceneDelta = sceneOnlyDelta();
    const concealment = { concealedEntityIds: ['anna', 'boris'], revealedEntityIds: [] };

    // Нечего раскрывать в этот ход — вкладывать нечего, дельта не трогается.
    expect(withStoryV2ConcealmentFallback(sceneDelta, concealment, 3, labelOf)).toBe(sceneDelta);
    // Тот же короткий путь держится и когда самой дельты экстракта тоже нет: null → null, а не
    // синтезируется пустая дельта на пустом месте.
    expect(withStoryV2ConcealmentFallback(null, concealment, 3, labelOf)).toBeNull();
  });

  it('sceneDelta === null и есть раскрытые — собирает минимальную валидную дельту вместо потерянного экстракта', () => {
    const concealment = { concealedEntityIds: ['anna', 'boris'], revealedEntityIds: ['boris'] };

    const delta = withStoryV2ConcealmentFallback(null, concealment, 5, labelOf);

    expect(delta).toEqual({
      version: 1,
      stats: [],
      flags: [],
      scene: {
        // Борис раскрылся — его больше нет в concealedPresent, Анна осталась.
        concealedPresent: ['anna'],
        sceneChanges: [
          {
            turnIndex: 5,
            kind: 'character-revealed',
            detail: 'Борис обнаруживает себя — оказывается, всё это время был здесь.',
            entityId: 'boris',
          },
        ],
      },
      debug: { mechanicsUsed: ['scene-concealment-v2'], rationale: '' },
    });
  });

  it('sceneDelta с несвязанными полями — прочие поля дельты и несвязанные scene-поля выживают, а устаревшие concealedPresent/sceneChanges ПОЛНОСТЬЮ заменяются (не сливаются)', () => {
    const sceneDelta: StoryMechanicsStateDelta = {
      version: 1,
      stats: [{ key: 'tension', delta: 1 }],
      flags: [{ key: 'alarmed', value: true }],
      scene: {
        location: 'Кухня',
        // Устаревшие значения из прошлого хода/повреждённого экстракта — фолбэк должен их перебить,
        // а не дописать поверх.
        concealedPresent: ['stale'],
        sceneChanges: [
          { turnIndex: 0, kind: 'character-added', detail: 'устаревшая запись', entityId: 'ghost' },
        ],
      },
      debug: { mechanicsUsed: ['scene-extract-v2'], rationale: 'экстракт отработал' },
    };
    const concealment = { concealedEntityIds: ['anna'], revealedEntityIds: ['boris'] };

    const delta = withStoryV2ConcealmentFallback(sceneDelta, concealment, 7, labelOf);

    // stats/flags/debug — из ОРИГИНАЛЬНОЙ sceneDelta, фолбэк их не трогает.
    expect(delta?.stats).toEqual([{ key: 'tension', delta: 1 }]);
    expect(delta?.flags).toEqual([{ key: 'alarmed', value: true }]);
    expect(delta?.debug).toEqual({ mechanicsUsed: ['scene-extract-v2'], rationale: 'экстракт отработал' });
    expect(delta?.scene).toEqual({
      // location — несвязанное scene-поле, выжило.
      location: 'Кухня',
      // concealedPresent/sceneChanges — свежие значения фолбэка, старые полностью вытеснены.
      concealedPresent: ['anna'],
      sceneChanges: [
        {
          turnIndex: 7,
          kind: 'character-revealed',
          detail: 'Борис обнаруживает себя — оказывается, всё это время был здесь.',
          entityId: 'boris',
        },
      ],
    });
  });

  it('id одновременно в concealedEntityIds и revealedEntityIds — исключается из итогового concealedPresent', () => {
    const concealment = { concealedEntityIds: ['anna', 'boris'], revealedEntityIds: ['anna'] };

    const delta = withStoryV2ConcealmentFallback(null, concealment, 1, labelOf);

    expect(delta?.scene).toMatchObject({ concealedPresent: ['boris'] });
  });

  it('несколько revealedEntityIds — по одной записи sceneChanges на каждого, с правильным лейблом/entityId/turnIndex', () => {
    const concealment = { concealedEntityIds: [], revealedEntityIds: ['anna', 'vera'] };

    const delta = withStoryV2ConcealmentFallback(null, concealment, 9, labelOf);

    expect(delta?.scene).toEqual({
      concealedPresent: [],
      sceneChanges: [
        {
          turnIndex: 9,
          kind: 'character-revealed',
          detail: 'Анна обнаруживает себя — оказывается, всё это время был здесь.',
          entityId: 'anna',
        },
        {
          turnIndex: 9,
          kind: 'character-revealed',
          detail: 'Вера обнаруживает себя — оказывается, всё это время был здесь.',
          entityId: 'vera',
        },
      ],
    });
  });
});

describe('withStoryV2SpokeDeltas (fold into scene delta, Ф1 turn-taking)', () => {
  const spoke = [{ entityId: 'anna', turnIndex: 2 }];

  it('returns the scene delta untouched when there are no spoke deltas', () => {
    const sceneDelta = sceneOnlyDelta();
    expect(withStoryV2SpokeDeltas(sceneDelta, [])).toBe(sceneDelta);
  });

  it('builds a minimal spoke-only delta when the LLM scene extract was empty', () => {
    const delta = withStoryV2SpokeDeltas(null, spoke);

    expect(delta).toEqual({
      version: 1,
      stats: [],
      flags: [],
      scene: { spokeDeltas: spoke },
      debug: { mechanicsUsed: ['scene-spoke-v2'], rationale: '' },
    });
  });

  it('folds spoke deltas into an existing scene delta without dropping other fields', () => {
    const delta = withStoryV2SpokeDeltas(sceneOnlyDelta(), spoke);

    expect(delta?.scene).toEqual({
      currentThread: 'Спор о наследстве.',
      spokeDeltas: spoke,
    });
  });

  it('advances turnCount alongside spoke deltas when a next turn count is given', () => {
    const delta = withStoryV2SpokeDeltas(null, spoke, 4);

    expect(delta?.scene).toEqual({ spokeDeltas: spoke, turnCount: 4 });
  });

  it('advances turnCount even when nobody spoke this turn (silence window must not freeze)', () => {
    const delta = withStoryV2SpokeDeltas(sceneOnlyDelta(), [], 4);

    expect(delta?.scene).toEqual({ currentThread: 'Спор о наследстве.', turnCount: 4 });
  });
});

function proposal(entityId: string, perception: readonly string[]): StoryNpcPrivateProposal {
  return {
    entityId,
    psycheSignals: [],
    perceptionDeltas: perception.map((text) => ({ text })),
  };
}

function sceneOnlyDelta(): StoryMechanicsStateDelta {
  return {
    version: 1,
    stats: [],
    flags: [],
    scene: { currentThread: 'Спор о наследстве.' },
    debug: { mechanicsUsed: ['scene-extract-v2'], rationale: '' },
  };
}
