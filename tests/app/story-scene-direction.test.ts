import { describe, expect, it } from 'vitest';
import type { StorySession } from '@features/story/story-session-model';
import {
  getSceneDirection,
  getSceneDirectionSummaryLabel,
  parseSceneToneTags,
  toSceneDirectionFormDraft,
} from '@features/story/session/story-scene-direction';

function sessionWithDirection(direction: Record<string, unknown> | undefined): StorySession {
  return {
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'playing',
        preparationRequired: false,
        sceneSetup: direction === undefined ? {} : { sceneDirection: direction },
      },
    },
  } as unknown as StorySession;
}

describe('story scene direction model', () => {
  it('defaults to auto tempo and empty tone when nothing is stored', () => {
    const direction = getSceneDirection(sessionWithDirection(undefined));

    expect(direction).toEqual({ tempo: 'auto', toneTags: [], notes: '', maxReactors: 3 });
    expect(getSceneDirectionSummaryLabel(direction)).toBe('не задан');
  });

  it('reads persisted tempo, tone tags, notes and reactor cap', () => {
    const direction = getSceneDirection(
      sessionWithDirection({
        tempo: 'fast',
        toneTags: ['тёплый', 'напряжённый'],
        notes: 'Держи подтекст.',
        maxReactors: 5,
      }),
    );

    expect(direction).toEqual({
      tempo: 'fast',
      toneTags: ['тёплый', 'напряжённый'],
      notes: 'Держи подтекст.',
      maxReactors: 5,
    });
    expect(getSceneDirectionSummaryLabel(direction)).toBe(
      'Быстрый · тон: тёплый, напряжённый · + заметка',
    );
    expect(toSceneDirectionFormDraft(direction)).toEqual({
      tempo: 'fast',
      toneTagsText: 'тёплый, напряжённый',
      notes: 'Держи подтекст.',
      maxReactors: 5,
    });
  });

  it('falls back to auto for an unknown tempo value', () => {
    expect(getSceneDirection(sessionWithDirection({ tempo: 'turbo' })).tempo).toBe('auto');
  });

  it('parses tone tags, trimming, splitting and de-duplicating', () => {
    expect(parseSceneToneTags('тёплый, напряжённый,  тёплый \n ироничный')).toEqual([
      'тёплый',
      'напряжённый',
      'ироничный',
    ]);
    expect(parseSceneToneTags('   ,  , ')).toEqual([]);
  });

  it('caps tone tags at twelve entries', () => {
    const input = Array.from({ length: 20 }, (_, index) => `тег-${index}`).join(', ');

    expect(parseSceneToneTags(input)).toHaveLength(12);
  });
});
