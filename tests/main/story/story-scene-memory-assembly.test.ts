import { describe, expect, it } from 'vitest';
import { buildStorySceneSharedMemory } from '@main/story/story-scene-memory-assembly';
import type { StorySceneDirection } from '@shared/story-scene-settings';
import type { StoryMechanicsSceneState } from '@shared/story-state';

function scene(overrides: Partial<StoryMechanicsSceneState> = {}): StoryMechanicsSceneState {
  return {
    location: 'Кухня',
    participants: ['anna', 'max'],
    timeBlock: 'утро',
    toneTags: [],
    objective: null,
    ...overrides,
  };
}

function direction(overrides: Partial<StorySceneDirection> = {}): StorySceneDirection {
  return { tempo: 'auto', toneTags: [], notes: '', ...overrides };
}

describe('buildStorySceneSharedMemory', () => {
  it('falls back present to participants when the snapshot has no live present set', () => {
    const shared = buildStorySceneSharedMemory({ scene: scene(), sceneDirection: direction() });

    expect(shared.present).toEqual(['anna', 'max']);
    expect(shared.tone).toBeNull();
    expect(shared.tempo).toBeNull();
    expect(shared.objectStates).toEqual([]);
    expect(shared.beats).toEqual([]);
  });

  it('uses the live present set and maps tone/tempo from scene direction', () => {
    const shared = buildStorySceneSharedMemory({
      scene: scene({
        present: ['anna'],
        currentThread: 'кто оставил записку',
        beats: [{ id: 'b1', text: 'Анна вошла', turnIndex: 0 }],
      }),
      sceneDirection: direction({ tempo: 'fast', toneTags: ['напряжённый', 'тёплый'] }),
    });

    expect(shared.present).toEqual(['anna']);
    expect(shared.currentThread).toBe('кто оставил записку');
    expect(shared.tone).toBe('напряжённый, тёплый');
    expect(shared.tempo).toBe('fast');
    expect(shared.beats).toHaveLength(1);
  });
});
