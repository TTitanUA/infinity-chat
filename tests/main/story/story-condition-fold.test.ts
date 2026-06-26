// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { foldStoryConditionClearsIntoDelta } from '@main/story/story-runtime-narrator-response';
import type { StoryMechanicsStateDelta, StorySceneConditionDelta } from '@shared/story-state';

function extractionDelta(): StoryMechanicsStateDelta {
  return {
    version: 1,
    stats: [],
    flags: [],
    scene: {
      beats: [{ id: 'b-5-0', text: 'что-то случилось', turnIndex: 5 }],
      conditionDeltas: [{ entityId: 'morvein', op: 'add', tag: 'горькая решимость', since: 5 }],
    },
    debug: { mechanicsUsed: ['scene-extract-v2'], rationale: '' },
  };
}

const CLEARS: StorySceneConditionDelta[] = [
  { entityId: 'saira', op: 'clear', tag: 'застывшее оцепенение' },
  { entityId: 'saira', op: 'clear', tag: 'жгучее любопытство' },
];

describe('foldStoryConditionClearsIntoDelta', () => {
  it('returns the delta untouched when there are no clears', () => {
    const delta = extractionDelta();
    expect(foldStoryConditionClearsIntoDelta(delta, [])).toBe(delta);
  });

  it('builds a consolidation-only delta when extraction produced nothing', () => {
    const folded = foldStoryConditionClearsIntoDelta(null, CLEARS);

    expect(folded).not.toBeNull();
    expect(folded?.scene?.conditionDeltas).toEqual(CLEARS);
    expect(folded?.debug.mechanicsUsed).toEqual(['condition-consolidation']);
  });

  it('prepends clears before extraction adds and tags provenance (single snapshot)', () => {
    const folded = foldStoryConditionClearsIntoDelta(extractionDelta(), CLEARS);

    // Клиры идут ПЕРЕД add — текущий ход может заново подтвердить снятый как дубль тег.
    expect(folded?.scene?.conditionDeltas).toEqual([
      { entityId: 'saira', op: 'clear', tag: 'застывшее оцепенение' },
      { entityId: 'saira', op: 'clear', tag: 'жгучее любопытство' },
      { entityId: 'morvein', op: 'add', tag: 'горькая решимость', since: 5 },
    ]);
    // Прочие поля сцены (beats) сохранены; провенанс дополнен.
    expect(folded?.scene?.beats).toHaveLength(1);
    expect(folded?.debug.mechanicsUsed).toEqual(['scene-extract-v2', 'condition-consolidation']);
  });

  it('caps the merged condition deltas at the schema limit of 32', () => {
    const manyClears: StorySceneConditionDelta[] = Array.from({ length: 40 }, (_, index) => ({
      entityId: 'saira',
      op: 'clear' as const,
      tag: `дубль-${index}`,
    }));
    const folded = foldStoryConditionClearsIntoDelta(extractionDelta(), manyClears);

    expect(folded?.scene?.conditionDeltas).toHaveLength(32);
  });
});
