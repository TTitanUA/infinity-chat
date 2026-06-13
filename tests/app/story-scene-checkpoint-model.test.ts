import { describe, expect, it } from 'vitest';
import {
  formatSceneCheckpointRangeLabel,
  formatSceneCheckpointStatusLabel,
  getSceneCheckpointReviewCount,
} from '@features/story/story-scene-checkpoint-model';
import { sceneCheckpoint } from './story-session-screen-test-utils';

describe('story scene checkpoint model', () => {
  it('formats status and range labels', () => {
    expect(formatSceneCheckpointStatusLabel('pending')).toBe('Ожидает');
    expect(formatSceneCheckpointStatusLabel('edited')).toBe('Исправлено');
    expect(formatSceneCheckpointRangeLabel(sceneCheckpoint())).toBe('Ходы 1-2');
  });

  it('counts actionable checkpoints only', () => {
    expect(
      getSceneCheckpointReviewCount([
        sceneCheckpoint({ id: 'pending', metadata: { ...sceneCheckpoint().metadata } }),
        sceneCheckpoint({
          id: 'approved',
          metadata: { ...sceneCheckpoint().metadata, reviewStatus: 'approved' },
        }),
        sceneCheckpoint({
          id: 'excluded',
          metadata: {
            ...sceneCheckpoint().metadata,
            excludedFromCompletion: true,
            reviewStatus: 'excluded',
          },
        }),
      ]),
    ).toBe(1);
  });
});
