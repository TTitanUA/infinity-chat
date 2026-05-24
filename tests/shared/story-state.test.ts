import { describe, expect, it } from 'vitest';
import { applyStoryMechanicsDelta, createInitialStoryMechanicsState } from '@shared/story-state';
import type { StoryProjectSettings, StoryScenePreparation } from '@shared/story-settings';

describe('story mechanics state', () => {
  it('derives initial state from project stats and confirmed scene setup', () => {
    const projectSettings = storyProjectSettings();
    const sceneSetup = confirmedSceneSetup();

    const state = createInitialStoryMechanicsState({ projectSettings, sceneSetup });

    expect(state).toEqual({
      version: 1,
      stats: [
        {
          id: 'energy',
          label: 'Energy',
          min: -3,
          max: 3,
          value: 1,
          note: 'Starts rested.',
        },
        {
          id: 'stress',
          label: 'Stress',
          min: 0,
          max: 5,
          value: 2,
        },
      ],
      flags: {},
      scene: {
        location: 'Kitchen',
        participants: ['hero', 'roommate'],
        timeBlock: null,
        toneTags: [],
        objective: 'Make breakfast before work.',
      },
    });
  });

  it('applies stat deltas with clamping to configured bounds', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const result = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [
          { id: 'energy', delta: 10, reason: 'Coffee kicks in.' },
          { id: 'stress', delta: -10, reason: 'Quiet morning.' },
        ],
        flags: [],
        debug: {
          mechanicsUsed: ['stats'],
          rationale: 'Morning conditions changed.',
        },
      },
    });

    expect(result.state.stats).toEqual([
      expect.objectContaining({ id: 'energy', value: 3 }),
      expect.objectContaining({ id: 'stress', value: 0 }),
    ]);
    expect(result.appliedDelta.stats).toEqual([
      { id: 'energy', delta: 10, reason: 'Coffee kicks in.' },
      { id: 'stress', delta: -10, reason: 'Quiet morning.' },
    ]);
    expect(result.rejectedChanges).toEqual([]);
  });

  it('uses explicit stat value instead of delta when both are present', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const result = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [{ id: 'energy', delta: -3, value: 2, reason: 'Deliberate override.' }],
        flags: [],
        debug: {
          mechanicsUsed: ['stats'],
          rationale: 'Explicit value from extractor.',
        },
      },
    });

    expect(result.state.stats.find((stat) => stat.id === 'energy')?.value).toBe(2);
  });

  it('ignores unknown stat ids and reports rejected changes', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const result = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [
          { id: 'unknown', value: 3, reason: 'Hallucinated stat.' },
          { id: 'energy', delta: 1 },
        ],
        flags: [],
        debug: {
          mechanicsUsed: ['stats'],
          rationale: 'Mixed known and unknown updates.',
        },
      },
    });

    expect(result.state.stats.find((stat) => stat.id === 'energy')?.value).toBe(2);
    expect(result.appliedDelta.stats).toEqual([{ id: 'energy', delta: 1 }]);
    expect(result.rejectedChanges).toEqual([
      {
        kind: 'stat',
        id: 'unknown',
        reason: 'Unknown stat id.',
      },
    ]);
  });

  it('applies flags and scene fields without mutating project settings', () => {
    const projectSettings = storyProjectSettings();
    const state = createInitialStoryMechanicsState({
      projectSettings,
      sceneSetup: confirmedSceneSetup(),
    });

    const result = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [
          { id: 'hasCoffee', value: true, reason: 'Cup poured.' },
          { id: 'coins', value: 2 },
        ],
        scene: {
          location: 'Hallway',
          timeBlock: 'morning',
          toneTags: ['cozy', 'hurried'],
          objective: 'Catch the tram.',
        },
        debug: {
          mechanicsUsed: ['flags', 'scene'],
          rationale: 'The scene moved forward.',
        },
      },
    });

    expect(result.state.flags).toEqual({ hasCoffee: true, coins: 2 });
    expect(result.state.scene).toEqual({
      location: 'Hallway',
      participants: ['hero', 'roommate'],
      timeBlock: 'morning',
      toneTags: ['cozy', 'hurried'],
      objective: 'Catch the tram.',
    });
    expect(projectSettings.mechanics.stats[0]?.value).toBe(1);
    expect(state.scene.location).toBe('Kitchen');
  });
});

function storyProjectSettings(): StoryProjectSettings {
  return {
    genre: 'slice-of-life',
    premise: 'A grounded morning routine.',
    tone: 'Warm and observant.',
    playerRole: 'The protagonist.',
    narration: 'second-person',
    responseMode: 'hybrid',
    choicesPerTurn: 3,
    showChoicesByDefault: true,
    mechanics: {
      profile: 'light',
      templateId: 'slice-of-life',
      stats: [
        {
          id: 'energy',
          label: 'Energy',
          min: -3,
          max: 3,
          value: 1,
          note: 'Starts rested.',
        },
        {
          id: 'stress',
          label: 'Stress',
          min: 0,
          max: 5,
          value: 2,
        },
      ],
    },
    characterAgentsEnabled: false,
    memoryEnabled: true,
    filesEnabled: true,
  };
}

function confirmedSceneSetup(): StoryScenePreparation {
  return {
    confirmed: true,
    confirmedAt: '2026-05-25T08:00:00.000Z',
    location: 'Kitchen',
    participants: ['hero', 'roommate'],
    npcAgents: [],
    openingSituation: 'Make breakfast before work.',
    possibleDevelopments: [],
    softLengthTarget: {
      unit: 'turns',
      value: null,
      note: '',
    },
    references: {
      fileIds: [],
      memoryItemIds: [],
      storyEntityIds: [],
      storyEventIds: [],
    },
  };
}
