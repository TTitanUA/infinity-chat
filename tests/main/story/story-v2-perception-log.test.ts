// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStoryV2PerceptionDeltas,
  buildStoryV2PerceptionLogByEntityId,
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
