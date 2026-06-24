import { describe, expect, it } from 'vitest';
import {
  buildStorySceneSharedMemory,
  STORY_PROMPT_MAX_OPEN_QUESTIONS,
} from '@main/story/story-scene-memory-assembly';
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

  it('honors an explicit empty present as «nobody in frame» instead of reverting to participants', () => {
    // Регрессия бага пульта сцены: ручной вывод всех из кадра (present: []) не должен откатываться
    // обратно ко всем участникам — иначе тумблер «в кадре» не работает.
    const shared = buildStorySceneSharedMemory({
      scene: scene({ present: [] }),
      sceneDirection: direction(),
    });

    expect(shared.present).toEqual([]);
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

  it('caps open questions to the most recent open ones and drops resolved ones', () => {
    const openQuestions = [
      { id: 'q-resolved', text: 'устаревший вопрос', status: 'resolved' as const },
      ...Array.from({ length: 10 }, (_, index) => ({
        id: `q${index}`,
        text: `вопрос ${index}`,
        status: 'open' as const,
      })),
    ];

    const shared = buildStorySceneSharedMemory({
      scene: scene({ openQuestions }),
      sceneDirection: direction(),
    });

    expect(shared.openQuestions).toHaveLength(STORY_PROMPT_MAX_OPEN_QUESTIONS);
    // Самые недавние открытые (хвост массива), без resolved и без устаревших.
    expect(shared.openQuestions.map((question) => question.id)).toEqual([
      'q4',
      'q5',
      'q6',
      'q7',
      'q8',
      'q9',
    ]);
    expect(shared.openQuestions.some((question) => question.status === 'resolved')).toBe(false);
  });
});
