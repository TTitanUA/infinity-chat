import { describe, expect, it } from 'vitest';
import {
  applyStoryMechanicsDelta,
  buildInitialStorySceneConditions,
  buildInitialStorySceneGoals,
  buildInitialStoryScenePositions,
  computeStoryNpcAgenda,
  createInitialStoryMechanicsState,
  deriveStorySceneGoalId,
  formatStorySceneActiveGoalTexts,
  MAX_STORY_ESTABLISHED_FACTS,
  MAX_STORY_SCENE_CONDITIONS_PER_ENTITY,
  MAX_STORY_SCENE_GOALS_PER_ENTITY,
  MAX_STORY_SCENE_CHANGES,
  MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES,
  resolveStorySceneConcealedPresent,
  resolveStoryScenePresent,
  STORY_SCENE_BEATS_RETAINED,
  STORY_SCENE_OPEN_QUESTIONS_RETAINED,
  STORY_SCENE_RESOLVED_QUESTIONS_RETAINED,
  storyMechanicsStateSchema,
  storyTurnsSinceLastSpoke,
} from '@shared/story-state';
import type { StoryMechanicsSceneState } from '@shared/story-state';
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

  it('appends and de-duplicates established facts across scene deltas', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          location: 'Riverside path',
          establishedFacts: [
            'Moved from the kitchen to the riverside',
            'Asked about grandfather',
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Scene moved.' },
      },
    });

    expect(first.state.scene.location).toBe('Riverside path');
    expect(first.state.scene.establishedFacts).toEqual([
      'Moved from the kitchen to the riverside',
      'Asked about grandfather',
    ]);

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          establishedFacts: [
            'Asked about grandfather',
            'Grandfather is the reason for the visit',
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'New fact established.' },
      },
    });

    expect(second.state.scene.establishedFacts).toEqual([
      'Moved from the kitchen to the riverside',
      'Asked about grandfather',
      'Grandfather is the reason for the visit',
    ]);
    expect(second.state.scene.location).toBe('Riverside path');
  });

  it('caps established facts to the most recent MAX_STORY_ESTABLISHED_FACTS entries', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    for (let index = 0; index < MAX_STORY_ESTABLISHED_FACTS + 6; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { establishedFacts: [`Fact ${index}`] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Accumulate.' },
        },
      }).state;
    }

    expect(current.scene.establishedFacts).toHaveLength(MAX_STORY_ESTABLISHED_FACTS);
    expect(current.scene.establishedFacts?.[0]).toBe('Fact 6');
    expect(current.scene.establishedFacts?.at(-1)).toBe(
      `Fact ${MAX_STORY_ESTABLISHED_FACTS + 5}`,
    );
  });

  it('does not introduce v2 scene fields when no delta touches them', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const result = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { location: 'Hallway' },
        debug: { mechanicsUsed: ['scene'], rationale: 'Just moved.' },
      },
    });

    expect(result.state.scene).not.toHaveProperty('beats');
    expect(result.state.scene).not.toHaveProperty('objectStates');
    expect(result.state.scene).not.toHaveProperty('positions');
    expect(result.state.scene).not.toHaveProperty('openQuestions');
    expect(result.state.scene).not.toHaveProperty('present');
    expect(result.state.scene).not.toHaveProperty('currentThread');
    expect(result.state.scene).not.toHaveProperty('perceptionLog');
  });

  it('appends per-persona perception deltas into windowed perception logs', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionDeltas: [
            { entityId: 'roommate', turnIndex: 0, text: 'Hero looks tense.' },
            { entityId: 'hero', turnIndex: 0, text: 'Roommate is hiding something.' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Observations logged.' },
      },
    });

    expect(first.state.scene.perceptionLog).toEqual({
      roommate: [{ turnIndex: 0, text: 'Hero looks tense.' }],
      hero: [{ turnIndex: 0, text: 'Roommate is hiding something.' }],
    });

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionDeltas: [{ entityId: 'roommate', turnIndex: 1, text: 'Hero glances at the door.' }],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'More observations.' },
      },
    });

    expect(second.state.scene.perceptionLog?.roommate).toEqual([
      { turnIndex: 0, text: 'Hero looks tense.' },
      { turnIndex: 1, text: 'Hero glances at the door.' },
    ]);
    // Other personas' windows are untouched.
    expect(second.state.scene.perceptionLog?.hero).toEqual([
      { turnIndex: 0, text: 'Roommate is hiding something.' },
    ]);
  });

  it('skips an exact repeat of the most recent perception entry', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { perceptionDeltas: [{ entityId: 'roommate', turnIndex: 0, text: 'Hero looks tense.' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'First.' },
      },
    });

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionDeltas: [
            // Same text (different whitespace/case) as the last entry → skipped.
            { entityId: 'roommate', turnIndex: 1, text: 'hero   looks tense.' },
            { entityId: 'roommate', turnIndex: 1, text: 'Hero relaxes a little.' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Repeat then new.' },
      },
    });

    expect(second.state.scene.perceptionLog?.roommate).toEqual([
      { turnIndex: 0, text: 'Hero looks tense.' },
      { turnIndex: 1, text: 'Hero relaxes a little.' },
    ]);
  });

  it('caps each perception window to the most recent MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    for (let index = 0; index < MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES + 4; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            perceptionDeltas: [{ entityId: 'roommate', turnIndex: index, text: `Observation ${index}` }],
          },
          debug: { mechanicsUsed: ['scene'], rationale: 'Accumulate.' },
        },
      }).state;
    }

    const window = current.scene.perceptionLog?.roommate ?? [];
    expect(window).toHaveLength(MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES);
    expect(window[0]?.text).toBe('Observation 4');
    expect(window.at(-1)?.text).toBe(`Observation ${MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES + 3}`);
  });

  it('overwrites a persona perception window wholesale via perceptionReplace (GM edit/delete)', () => {
    const seeded = applyStoryMechanicsDelta({
      state: createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      }),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionDeltas: [
            { entityId: 'roommate', turnIndex: 0, text: 'Hero looks tense.' },
            { entityId: 'roommate', turnIndex: 1, text: 'Hero hides a note.' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Seed.' },
      },
    }).state;

    expect(seeded.scene.perceptionLog?.roommate).toHaveLength(2);

    const replaced = applyStoryMechanicsDelta({
      state: seeded,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionReplace: {
            roommate: [{ turnIndex: 1, text: 'Hero hides a note.', pinned: true }],
          },
        },
        debug: { mechanicsUsed: ['gm-edit'], rationale: 'GM rewrite.' },
      },
    }).state;

    expect(replaced.scene.perceptionLog?.roommate).toEqual([
      { turnIndex: 1, text: 'Hero hides a note.', pinned: true },
    ]);
  });

  it('clears a persona perception window when perceptionReplace passes an empty list', () => {
    const seeded = applyStoryMechanicsDelta({
      state: createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      }),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionDeltas: [{ entityId: 'roommate', turnIndex: 0, text: 'Hero looks tense.' }],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Seed.' },
      },
    }).state;

    expect(seeded.scene.perceptionLog?.roommate).toHaveLength(1);

    const cleared = applyStoryMechanicsDelta({
      state: seeded,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { perceptionReplace: { roommate: [] } },
        debug: { mechanicsUsed: ['gm-edit'], rationale: 'GM clear.' },
      },
    }).state;

    expect(cleared.scene.perceptionLog ?? {}).not.toHaveProperty('roommate');
  });

  it('keeps pinned perception entries when the window overflows during append', () => {
    let current = applyStoryMechanicsDelta({
      state: createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      }),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          perceptionReplace: {
            roommate: [{ turnIndex: 0, text: 'Critical clue.', pinned: true }],
          },
        },
        debug: { mechanicsUsed: ['gm-edit'], rationale: 'Pin a clue.' },
      },
    }).state;

    for (let index = 1; index <= MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES + 4; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            perceptionDeltas: [{ entityId: 'roommate', turnIndex: index, text: `Observation ${index}` }],
          },
          debug: { mechanicsUsed: ['scene'], rationale: 'Flood.' },
        },
      }).state;
    }

    const window = current.scene.perceptionLog?.roommate ?? [];
    expect(window).toHaveLength(MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES);
    // Pinned clue survives at the head; the rest are the freshest unpinned observations.
    expect(window[0]).toEqual({ turnIndex: 0, text: 'Critical clue.', pinned: true });
    expect(window.filter((entry) => entry.pinned === true)).toHaveLength(1);
    expect(window.at(-1)?.text).toBe(`Observation ${MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES + 4}`);
  });

  it('replaces present and currentThread scalars from a scene delta', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { present: ['hero', 'roommate'], currentThread: 'Who left the note?' },
        debug: { mechanicsUsed: ['scene'], rationale: 'Establish present.' },
      },
    });

    expect(first.state.scene.present).toEqual(['hero', 'roommate']);
    expect(first.state.scene.currentThread).toBe('Who left the note?');

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { present: ['hero'], currentThread: null },
        debug: { mechanicsUsed: ['scene'], rationale: 'Roommate left.' },
      },
    });

    expect(second.state.scene.present).toEqual(['hero']);
    expect(second.state.scene.currentThread).toBeNull();
  });

  describe('concealed present (hidden presence / подслушивание)', () => {
    it('fully replaces concealedPresent from a scene delta rather than merging/appending', () => {
      const state = createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const first = applyStoryMechanicsDelta({
        state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { present: ['hero', 'roommate'], concealedPresent: ['hero', 'roommate'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Both hide.' },
        },
      });

      expect(first.state.scene.concealedPresent).toEqual(['hero', 'roommate']);

      const second = applyStoryMechanicsDelta({
        state: first.state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { concealedPresent: ['roommate'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Hero revealed.' },
        },
      });

      // Полная замена, а не мёрж/аппенд — 'hero' не должен всплыть рядом с 'roommate'.
      expect(second.state.scene.concealedPresent).toEqual(['roommate']);
    });

    it('prunes a departed entity from concealedPresent when present narrows in a LATER delta', () => {
      const state = createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const turn1 = applyStoryMechanicsDelta({
        state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { present: ['hero', 'roommate'], concealedPresent: ['roommate'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Roommate hides.' },
        },
      });

      expect(turn1.state.scene.concealedPresent).toEqual(['roommate']);

      const turn2 = applyStoryMechanicsDelta({
        state: turn1.state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { present: ['hero'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Roommate left, unrelated channel.' },
        },
      });

      // 'roommate' выпала из present ДРУГИМ каналом (не concealedPresent) на СЛЕДУЮЩЕМ ходу —
      // гигиена инварианта «скрытый ⊆ present» снимает и скрытость, иначе она пережила бы уход.
      expect(turn2.state.scene.concealedPresent).not.toContain('roommate');
      expect(turn2.state.scene.concealedPresent).toEqual([]);
    });

    it('prunes a concealed id excluded by present-narrowing within the SAME delta', () => {
      const state = createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const seeded = applyStoryMechanicsDelta({
        state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { present: ['hero', 'roommate'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Both present.' },
        },
      });

      const narrowed = applyStoryMechanicsDelta({
        state: seeded.state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          // 'roommate' одновременно помечена скрытой И исключена сужением present В ОДНОМ ходе.
          scene: { present: ['hero'], concealedPresent: ['hero', 'roommate'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Roommate leaves while being hidden.' },
        },
      });

      expect(narrowed.state.scene.concealedPresent).toEqual(['hero']);
    });

    it('leaves an existing concealedPresent untouched when a later delta does not mention it', () => {
      const state = createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const seeded = applyStoryMechanicsDelta({
        state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { present: ['hero', 'roommate'], concealedPresent: ['roommate'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Roommate hides.' },
        },
      });

      expect(seeded.state.scene.concealedPresent).toEqual(['roommate']);

      const unrelated = applyStoryMechanicsDelta({
        state: seeded.state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { location: 'Hallway' },
          debug: { mechanicsUsed: ['scene'], rationale: 'Unrelated field changes.' },
        },
      });

      expect(unrelated.state.scene.concealedPresent).toEqual(['roommate']);
      expect(unrelated.state.scene.location).toBe('Hallway');
    });

    it('has no concealedPresent key at all when no delta ever set it', () => {
      const state = createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      });

      const result = applyStoryMechanicsDelta({
        state,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { present: ['hero'] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Present set, concealment never touched.' },
        },
      });

      expect(result.state.scene).not.toHaveProperty('concealedPresent');
    });
  });

  it('upserts object states and positions by their key', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          objectStates: [{ id: 'door', label: 'Front door', state: 'closed' }],
          positions: [{ entityId: 'hero', pose: 'by the stove' }],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Establish.' },
      },
    });

    expect(first.state.scene.objectStates).toEqual([
      { id: 'door', label: 'Front door', state: 'closed' },
    ]);

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          objectStates: [{ id: 'door', label: 'Front door', state: 'open' }],
          positions: [
            { entityId: 'hero', pose: 'standing in the hallway' },
            { entityId: 'roommate', pose: 'on the stairs' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Door opened.' },
      },
    });

    expect(second.state.scene.objectStates).toEqual([
      { id: 'door', label: 'Front door', state: 'open' },
    ]);
    expect(second.state.scene.positions).toEqual([
      { entityId: 'hero', pose: 'standing in the hallway' },
      { entityId: 'roommate', pose: 'on the stairs' },
    ]);
  });

  it('poses v2: merges position slots (pose/anchor/outfit) instead of replacing the whole entry', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const seeded = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          positions: [
            { entityId: 'hero', pose: 'сидит', anchor: 'за дальним столом', outfit: 'дорожный плащ' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'seed' },
      },
    });

    // Сменился только anchor — pose и outfit липнут из прежней записи.
    const moved = applyStoryMechanicsDelta({
      state: seeded.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { positions: [{ entityId: 'hero', anchor: 'у стойки' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'move' },
      },
    });

    expect(moved.state.scene.positions).toEqual([
      { entityId: 'hero', pose: 'сидит', anchor: 'у стойки', outfit: 'дорожный плащ' },
    ]);

    // Сменилась только одежда — стойка и якорь на месте.
    const changed = applyStoryMechanicsDelta({
      state: moved.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { positions: [{ entityId: 'hero', outfit: 'промокший плащ' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'wet' },
      },
    });

    expect(changed.state.scene.positions).toEqual([
      { entityId: 'hero', pose: 'сидит', anchor: 'у стойки', outfit: 'промокший плащ' },
    ]);
  });

  it('poses v2: positionClears removes the entry even when the same delta upserts it', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const seeded = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          positions: [
            { entityId: 'hero', pose: 'сидит' },
            { entityId: 'roommate', pose: 'у двери' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'seed' },
      },
    });

    const cleared = applyStoryMechanicsDelta({
      state: seeded.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          positions: [{ entityId: 'roommate', pose: 'уходит' }],
          positionClears: ['roommate'],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'departure clears pose' },
      },
    });

    expect(cleared.state.scene.positions).toEqual([{ entityId: 'hero', pose: 'сидит' }]);
  });

  it('upserts open questions by id and defaults status to open', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { openQuestions: [{ id: 'note', text: 'Who left the note?' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Question raised.' },
      },
    });

    expect(first.state.scene.openQuestions).toEqual([
      { id: 'note', text: 'Who left the note?', status: 'open' },
    ]);

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { openQuestions: [{ id: 'note', text: 'Who left the note?', status: 'resolved' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Question answered.' },
      },
    });

    expect(second.state.scene.openQuestions).toEqual([
      { id: 'note', text: 'Who left the note?', status: 'resolved' },
    ]);
  });

  it('carries aboutEntityIds on an open question through apply/merge', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const next = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          openQuestions: [
            { id: 'q-secret', text: 'Что скрывает Макс', status: 'open', aboutEntityIds: ['max'] },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Tagged question.' },
      },
    });

    expect(next.state.scene.openQuestions).toEqual([
      { id: 'q-secret', text: 'Что скрывает Макс', status: 'open', aboutEntityIds: ['max'] },
    ]);
  });

  it('carries askedByEntityId on an open question through apply/merge (Ф5)', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const next = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          openQuestions: [
            { id: 'q-mine', text: 'Куда делись деньги', status: 'open', askedByEntityId: 'roommate' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Tagged question.' },
      },
    });

    expect(next.state.scene.openQuestions).toEqual([
      { id: 'q-mine', text: 'Куда делись деньги', status: 'open', askedByEntityId: 'roommate' },
    ]);
  });

  it('appends beats and caps to the most recent STORY_SCENE_BEATS_RETAINED entries', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    for (let index = 0; index < STORY_SCENE_BEATS_RETAINED + 5; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { beats: [{ id: `beat-${index}`, text: `Beat ${index}`, turnIndex: index }] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Beat logged.' },
        },
      }).state;
    }

    expect(current.scene.beats).toHaveLength(STORY_SCENE_BEATS_RETAINED);
    expect(current.scene.beats?.[0]?.id).toBe('beat-5');
    expect(current.scene.beats?.at(-1)?.id).toBe(`beat-${STORY_SCENE_BEATS_RETAINED + 4}`);
  });

  it('ages out the oldest OPEN questions beyond STORY_SCENE_OPEN_QUESTIONS_RETAINED', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const total = STORY_SCENE_OPEN_QUESTIONS_RETAINED + 5;

    for (let index = 0; index < total; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: { openQuestions: [{ id: `q-${index}`, text: `Question ${index}`, status: 'open' }] },
          debug: { mechanicsUsed: ['scene'], rationale: 'Question raised.' },
        },
      }).state;
    }

    const open = current.scene.openQuestions ?? [];
    expect(open).toHaveLength(STORY_SCENE_OPEN_QUESTIONS_RETAINED);
    // Самые старые открытые погашены; держим последние RETAINED.
    expect(open[0]?.id).toBe('q-5');
    expect(open.at(-1)?.id).toBe(`q-${total - 1}`);
    expect(open.every((entry) => entry.status === 'open')).toBe(true);
  });

  it('keeps only a short tail of RESOLVED questions, never crowding out open ones', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    // Открываем, затем закрываем много вопросов; плюс один живой открытый.
    const resolvedTotal = STORY_SCENE_RESOLVED_QUESTIONS_RETAINED + 4;

    for (let index = 0; index < resolvedTotal; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            openQuestions: [{ id: `r-${index}`, text: `Resolved ${index}`, status: 'resolved' }],
          },
          debug: { mechanicsUsed: ['scene'], rationale: 'Question resolved.' },
        },
      }).state;
    }

    current = applyStoryMechanicsDelta({
      state: current,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { openQuestions: [{ id: 'live', text: 'Still open', status: 'open' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'New thread.' },
      },
    }).state;

    const questions = current.scene.openQuestions ?? [];
    const resolved = questions.filter((entry) => entry.status === 'resolved');
    const openOnes = questions.filter((entry) => entry.status === 'open');

    expect(resolved).toHaveLength(STORY_SCENE_RESOLVED_QUESTIONS_RETAINED);
    expect(resolved.at(-1)?.id).toBe(`r-${resolvedTotal - 1}`);
    // Живой открытый вопрос не вытеснен закрытыми.
    expect(openOnes.map((entry) => entry.id)).toContain('live');
  });

  it('adds a condition tag and keeps it across turns until an explicit clear', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const poisoned = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          conditionDeltas: [
            { entityId: 'hero', op: 'add', tag: 'отравлен', since: 3, severity: 'тяжёлое' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Poisoned.' },
      },
    });

    expect(poisoned.state.scene.conditions).toEqual({
      hero: [{ tag: 'отравлен', since: 3, severity: 'тяжёлое' }],
    });

    // A later turn that touches something else must NOT drop the active condition.
    const laterTurn = applyStoryMechanicsDelta({
      state: poisoned.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { location: 'Коридор' },
        debug: { mechanicsUsed: ['scene'], rationale: 'Moved.' },
      },
    });

    expect(laterTurn.state.scene.conditions?.hero).toEqual([
      { tag: 'отравлен', since: 3, severity: 'тяжёлое' },
    ]);
  });

  it('re-adds an existing tag preserving the original since while updating severity', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { conditionDeltas: [{ entityId: 'hero', op: 'add', tag: 'ранен', since: 2 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Wounded.' },
      },
    });

    const worsened = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          conditionDeltas: [
            { entityId: 'hero', op: 'add', tag: 'ранен', since: 5, severity: 'тяжёлое' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Worse.' },
      },
    });

    expect(worsened.state.scene.conditions?.hero).toEqual([
      { tag: 'ранен', since: 2, severity: 'тяжёлое' },
    ]);
  });

  it('clears a tag and drops the holder key when its last condition is removed', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const added = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          conditionDeltas: [
            { entityId: 'hero', op: 'add', tag: 'отравлен', since: 1 },
            { entityId: 'hero', op: 'add', tag: 'испуган', since: 1 },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Two conditions.' },
      },
    });

    const cured = applyStoryMechanicsDelta({
      state: added.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { conditionDeltas: [{ entityId: 'hero', op: 'clear', tag: 'отравлен' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Cured poison.' },
      },
    });

    expect(cured.state.scene.conditions?.hero).toEqual([{ tag: 'испуган', since: 1 }]);

    const fearGone = applyStoryMechanicsDelta({
      state: cured.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { conditionDeltas: [{ entityId: 'hero', op: 'clear', tag: 'испуган' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Calmed down.' },
      },
    });

    expect(fearGone.state.scene.conditions?.hero).toBeUndefined();
  });

  it('caps each condition list to the most recent MAX_STORY_SCENE_CONDITIONS_PER_ENTITY tags', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    for (let index = 0; index < MAX_STORY_SCENE_CONDITIONS_PER_ENTITY + 3; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            conditionDeltas: [{ entityId: 'hero', op: 'add', tag: `состояние-${index}`, since: index }],
          },
          debug: { mechanicsUsed: ['scene'], rationale: 'Accumulate.' },
        },
      }).state;
    }

    const conditions = current.scene.conditions?.hero ?? [];
    expect(conditions).toHaveLength(MAX_STORY_SCENE_CONDITIONS_PER_ENTITY);
    expect(conditions[0]?.tag).toBe('состояние-3');
    expect(conditions.at(-1)?.tag).toBe(`состояние-${MAX_STORY_SCENE_CONDITIONS_PER_ENTITY + 2}`);
  });

  it('collapses condition tags that differ only by case/ё/whitespace instead of piling duplicates', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { conditionDeltas: [{ entityId: 'hero', op: 'add', tag: 'Испуган', since: 1 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Scared.' },
      },
    });

    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          conditionDeltas: [{ entityId: 'hero', op: 'add', tag: '  испуган ', since: 4, severity: 'сильное' }],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Still scared.' },
      },
    });

    // Один тег (обрезанный), исходный since сохранён, severity обновлён — не два почти-одинаковых.
    expect(second.state.scene.conditions?.hero).toEqual([
      { tag: 'испуган', since: 1, severity: 'сильное' },
    ]);

    // clear по другому регистру тоже снимает нормализованный тег.
    const cleared = applyStoryMechanicsDelta({
      state: second.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { conditionDeltas: [{ entityId: 'hero', op: 'clear', tag: 'ИСПУГАН' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Calmed.' },
      },
    });

    expect(cleared.state.scene.conditions?.hero).toBeUndefined();
  });

  it('appends scene-change log entries across deltas and trims to the most recent window', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          sceneChanges: [{ turnIndex: 2, kind: 'location-changed', detail: 'Локация: Лес' }],
        },
        debug: { mechanicsUsed: ['gm-edit'], rationale: 'Location.' },
      },
    });
    const second = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          sceneChanges: [
            { turnIndex: 4, kind: 'character-added', detail: 'Добавлен персонаж: Сашка', entityId: 'sasha' },
          ],
        },
        debug: { mechanicsUsed: ['gm-edit'], rationale: 'Character.' },
      },
    });

    // Чистый append — обе записи на месте, в порядке внесения.
    expect(second.state.scene.sceneChanges).toEqual([
      { turnIndex: 2, kind: 'location-changed', detail: 'Локация: Лес' },
      { turnIndex: 4, kind: 'character-added', detail: 'Добавлен персонаж: Сашка', entityId: 'sasha' },
    ]);

    let current = second.state;
    for (let index = 0; index < MAX_STORY_SCENE_CHANGES + 3; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            sceneChanges: [{ turnIndex: index, kind: 'location-changed', detail: `Локация-${index}` }],
          },
          debug: { mechanicsUsed: ['gm-edit'], rationale: 'Spam.' },
        },
      }).state;
    }

    const changes = current.scene.sceneChanges ?? [];
    expect(changes).toHaveLength(MAX_STORY_SCENE_CHANGES);
    // Окно держит самые свежие — последняя запись соответствует последней итерации.
    expect(changes.at(-1)?.detail).toBe(`Локация-${MAX_STORY_SCENE_CHANGES + 2}`);
  });

  it('Ф5 (G-A): adds character-left as a scene-change kind additively (old snapshots without it still parse)', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    // Старый снапшот несёт только прежние два kind — enum расширился аддитивно, парсинг не должен
    // ломаться из-за появления нового значения где-то в кодовой базе.
    const legacySnapshot = {
      ...state,
      scene: {
        ...state.scene,
        sceneChanges: [
          { turnIndex: 1, kind: 'character-added', detail: 'Добавлен персонаж: X', entityId: 'x' },
          { turnIndex: 2, kind: 'location-changed', detail: 'Локация: Лес' },
        ],
      },
    };
    expect(() => storyMechanicsStateSchema.parse(legacySnapshot)).not.toThrow();

    // Новый kind применяется через ту же дельту, что и Ф5-код-гард сцены-экстракта (present + журнал).
    const withDeparture = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          present: ['hero'],
          sceneChanges: [
            { turnIndex: 3, kind: 'character-left', detail: 'Сашка покидает сцену.', entityId: 'sasha' },
          ],
        },
        debug: { mechanicsUsed: ['scene-extract-v2'], rationale: 'Departure.' },
      },
    });

    expect(withDeparture.state.scene.sceneChanges).toEqual([
      { turnIndex: 3, kind: 'character-left', detail: 'Сашка покидает сцену.', entityId: 'sasha' },
    ]);
    expect(withDeparture.state.scene.present).toEqual(['hero']);
  });

  it('adds a scene goal and keeps it across turns until an explicit close', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const added = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [{ entityId: 'hero', op: 'add', id: 'goal-key', text: 'найти ключ', since: 2 }],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'New goal.' },
      },
    });

    expect(added.state.scene.goals).toEqual({
      hero: [{ id: 'goal-key', text: 'найти ключ', status: 'active', since: 2 }],
    });

    // An unrelated later turn must not drop the active goal.
    const laterTurn = applyStoryMechanicsDelta({
      state: added.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { location: 'Коридор' },
        debug: { mechanicsUsed: ['scene'], rationale: 'Moved.' },
      },
    });

    expect(laterTurn.state.scene.goals?.hero).toEqual([
      { id: 'goal-key', text: 'найти ключ', status: 'active', since: 2 },
    ]);
  });

  it('re-adds an existing goal preserving the original since', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { goalDeltas: [{ entityId: 'hero', op: 'add', id: 'g1', text: 'уйти', since: 1 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Goal.' },
      },
    });

    const reAdded = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { goalDeltas: [{ entityId: 'hero', op: 'add', id: 'g1', text: 'уйти', since: 9 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Same goal again.' },
      },
    });

    expect(reAdded.state.scene.goals?.hero).toEqual([
      { id: 'g1', text: 'уйти', status: 'active', since: 1 },
    ]);
  });

  it('updates an existing goal text/status by id without touching since', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const added = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { goalDeltas: [{ entityId: 'hero', op: 'add', id: 'g1', text: 'найти ключ', since: 1 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Goal.' },
      },
    });

    const updated = applyStoryMechanicsDelta({
      state: added.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [{ entityId: 'hero', op: 'update', id: 'g1', text: 'найти золотой ключ', status: 'done' }],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Refine.' },
      },
    });

    expect(updated.state.scene.goals?.hero).toEqual([
      { id: 'g1', text: 'найти золотой ключ', status: 'done', since: 1 },
    ]);

    // update of an unknown id is a no-op (does not create a goal).
    const noop = applyStoryMechanicsDelta({
      state: added.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { goalDeltas: [{ entityId: 'hero', op: 'update', id: 'missing', text: 'x' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'No-op.' },
      },
    });

    expect(noop.state.scene.goals?.hero).toEqual([
      { id: 'g1', text: 'найти ключ', status: 'active', since: 1 },
    ]);
  });

  it('closes a goal by id and drops the holder key when its last goal is removed', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const added = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [
            { entityId: 'hero', op: 'add', id: 'g1', text: 'найти ключ', since: 1 },
            { entityId: 'hero', op: 'add', id: 'g2', text: 'открыть дверь', since: 1 },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Two goals.' },
      },
    });

    const closedOne = applyStoryMechanicsDelta({
      state: added.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { goalDeltas: [{ entityId: 'hero', op: 'close', id: 'g1' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Done.' },
      },
    });

    expect(closedOne.state.scene.goals?.hero).toEqual([
      { id: 'g2', text: 'открыть дверь', status: 'active', since: 1 },
    ]);

    const closedLast = applyStoryMechanicsDelta({
      state: closedOne.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { goalDeltas: [{ entityId: 'hero', op: 'close', id: 'g2' }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Done too.' },
      },
    });

    expect(closedLast.state.scene.goals?.hero).toBeUndefined();
  });

  it('caps each goal list to the most recent MAX_STORY_SCENE_GOALS_PER_ENTITY goals', () => {
    let current = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    for (let index = 0; index < MAX_STORY_SCENE_GOALS_PER_ENTITY + 3; index += 1) {
      current = applyStoryMechanicsDelta({
        state: current,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            goalDeltas: [{ entityId: 'hero', op: 'add', id: `g-${index}`, text: `цель-${index}`, since: index }],
          },
          debug: { mechanicsUsed: ['scene'], rationale: 'Accumulate.' },
        },
      }).state;
    }

    const goals = current.scene.goals?.hero ?? [];
    expect(goals).toHaveLength(MAX_STORY_SCENE_GOALS_PER_ENTITY);
    expect(goals[0]?.id).toBe('g-3');
    expect(goals.at(-1)?.id).toBe(`g-${MAX_STORY_SCENE_GOALS_PER_ENTITY + 2}`);
  });

  it('formatStorySceneActiveGoalTexts returns only active goal texts', () => {
    expect(
      formatStorySceneActiveGoalTexts([
        { id: 'g1', text: 'активная', status: 'active', since: 1 },
        { id: 'g2', text: 'закрытая', status: 'done', since: 1 },
        { id: 'g3', text: 'брошенная', status: 'dropped', since: 1 },
        { id: 'g4', text: 'ещё активная', status: 'active', since: 2 },
      ]),
    ).toEqual(['активная', 'ещё активная']);
  });

  it('seeds scene.goals from scene-prep actors[].goals (status active, since 0)', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: {
        ...confirmedSceneSetup(),
        actors: [
          { entityId: 'hero', controller: 'player', roleLabel: '', instructions: '', goals: [] },
          {
            entityId: 'roommate',
            controller: 'ai-personal',
            roleLabel: '',
            instructions: '',
            goals: ['разговорить героя', 'скрыть пропажу денег'],
          },
        ],
      },
    });

    expect(state.scene.goals?.roommate).toEqual([
      // A2: посев штампует lastProgressTurn: 0 (turnCount на старте сцены) — база для расчёта застоя.
      { id: deriveStorySceneGoalId('разговорить героя'), text: 'разговорить героя', status: 'active', since: 0, lastProgressTurn: 0 },
      { id: deriveStorySceneGoalId('скрыть пропажу денег'), text: 'скрыть пропажу денег', status: 'active', since: 0, lastProgressTurn: 0 },
    ]);
    // An actor with no goals contributes no holder key.
    expect(state.scene.goals?.hero).toBeUndefined();
  });

  it('omits scene.goals entirely when no actor carries an initial goal', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    expect(state.scene.goals).toBeUndefined();
  });

  it('seeded goal ids match what the 9a extractor derives, so a close by text removes them', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: {
        ...confirmedSceneSetup(),
        actors: [
          {
            entityId: 'roommate',
            controller: 'ai-personal',
            roleLabel: '',
            instructions: '',
            goals: ['скрыть пропажу денег'],
          },
        ],
      },
    });

    // 9a closes by deriving the same id from the (verbatim) goal text.
    const closed = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [
            { entityId: 'roommate', op: 'close', id: deriveStorySceneGoalId('скрыть пропажу денег') },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: 'Goal abandoned.' },
      },
    });

    expect(closed.state.scene.goals?.roommate).toBeUndefined();
  });

  it('buildInitialStorySceneGoals dedupes by id within an actor and caps the window', () => {
    const manyGoals = Array.from(
      { length: MAX_STORY_SCENE_GOALS_PER_ENTITY + 3 },
      (_value, index) => `цель ${index}`,
    );

    const seeded = buildInitialStorySceneGoals([
      { entityId: 'a', goals: ['найти ключ', '  найти ключ  ', ''] },
      { entityId: 'b', goals: manyGoals },
      { entityId: 'c', goals: [] },
    ]);

    // Duplicate (after trim) collapses to one goal.
    expect(seeded.a).toHaveLength(1);
    expect(seeded.a?.[0]?.text).toBe('найти ключ');
    // Window capped.
    expect(seeded.b).toHaveLength(MAX_STORY_SCENE_GOALS_PER_ENTITY);
    // Empty actor omitted.
    expect(seeded.c).toBeUndefined();
  });

  it('seeds initial positions and conditions from scene setup actors', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: {
        ...confirmedSceneSetup(),
        actors: [
          {
            controller: 'ai-personal',
            entityId: 'hero',
            goals: [],
            conditions: ['встревожен', 'в костюме'],
            position: { pose: 'стоит у окна' },
            instructions: '',
            roleLabel: '',
          },
          {
            controller: 'ai-personal',
            entityId: 'roommate',
            goals: ['заварить чай'],
            conditions: [],
            instructions: '',
            roleLabel: '',
          },
        ],
      } as unknown as StoryScenePreparation,
    });

    expect(state.scene.positions).toEqual([{ entityId: 'hero', pose: 'стоит у окна' }]);
    expect(state.scene.conditions).toEqual({
      hero: [
        { tag: 'встревожен', since: 0 },
        { tag: 'в костюме', since: 0 },
      ],
    });
    expect(state.scene.goals).toEqual({
      roommate: [expect.objectContaining({ text: 'заварить чай', status: 'active', since: 0 })],
    });
  });

  it('buildInitialStoryScenePositions and Conditions seed observable state and cap windows', () => {
    const positions = buildInitialStoryScenePositions([
      { entityId: 'a', position: { pose: '  сидит у окна  ' } },
      { entityId: 'b', position: { pose: '' } },
      { entityId: 'c' },
    ]);

    // Empty pose and missing position are skipped; pose is trimmed.
    expect(positions).toEqual([{ entityId: 'a', pose: 'сидит у окна' }]);

    const manyTags = Array.from(
      { length: MAX_STORY_SCENE_CONDITIONS_PER_ENTITY + 2 },
      (_value, index) => `тег ${index}`,
    );
    const conditions = buildInitialStorySceneConditions([
      { entityId: 'a', conditions: ['ранен', '  ранен  ', ''] },
      { entityId: 'b', conditions: manyTags },
      { entityId: 'c', conditions: [] },
    ]);

    // Duplicate (after trim) collapses; empty dropped.
    expect(conditions.a).toEqual([{ tag: 'ранен', since: 0 }]);
    // Window capped.
    expect(conditions.b).toHaveLength(MAX_STORY_SCENE_CONDITIONS_PER_ENTITY);
    // Empty actor omitted.
    expect(conditions.c).toBeUndefined();
  });

  it('applies spokeDeltas as an upsert-max into scene.spokeLog without mutating the source scene', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const first = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 2 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'First spoke.' },
      },
    });

    expect(first.state.scene.spokeLog).toEqual({ a: 2 });
    // Клонирование не мутирует исходный scene (у исходного state ещё нет spokeLog).
    expect(state.scene.spokeLog).toBeUndefined();

    const raised = applyStoryMechanicsDelta({
      state: first.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 5 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Spoke again, later turn.' },
      },
    });

    // Больший turnIndex поднимает значение (upsert max).
    expect(raised.state.scene.spokeLog).toEqual({ a: 5 });
    // Предыдущий снапшот не мутировался.
    expect(first.state.scene.spokeLog).toEqual({ a: 2 });

    const stale = applyStoryMechanicsDelta({
      state: raised.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 1 }] },
        debug: { mechanicsUsed: ['scene'], rationale: 'Stale replay, earlier turn.' },
      },
    });

    // Меньший turnIndex НЕ понижает значение.
    expect(stale.state.scene.spokeLog).toEqual({ a: 5 });
  });

  it('sets scene.turnCount from a delta (monotonic per-turn counter)', () => {
    const state = createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: confirmedSceneSetup(),
    });

    const next = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { turnCount: 3 },
        debug: { mechanicsUsed: ['scene'], rationale: 'Turn advanced.' },
      },
    });

    expect(next.state.scene.turnCount).toBe(3);
    // Исходный снапшот не мутирован.
    expect(state.scene.turnCount).toBeUndefined();
  });
});

describe('story scene goal progress via spokeDeltas (B4/А2 autonomy)', () => {
  const sceneWithGoals = () =>
    createInitialStoryMechanicsState({
      projectSettings: storyProjectSettings(),
      sceneSetup: {
        ...confirmedSceneSetup(),
        actors: [
          { entityId: 'a', controller: 'ai-personal', roleLabel: '', instructions: '', goals: ['продать сукно'] },
          { entityId: 'b', controller: 'ai-personal', roleLabel: '', instructions: '', goals: ['найти брата'] },
        ],
      },
    });

  // Прогресс штампуется ПОСТ-инкрементным scene.turnCount хода (next.turnCount), а не spokeDeltas.turnIndex
  // (тот пре-инкрементный, для Ф1 spokeLog). Так только что двинутая цель на след. ходу читается застоем 0.
  it('stamps lastProgressTurn on the speaker active goals using the post-increment turnCount', () => {
    const state = sceneWithGoals();
    // Sanity: посев штампует 0.
    expect(state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(0);

    const next = applyStoryMechanicsDelta({
      state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        // Реальный ход: spokeDeltas (пре-инкремент 3) + новый scene.turnCount (пост-инкремент 4).
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 3 }], turnCount: 4 },
        debug: { mechanicsUsed: ['scene'], rationale: 'A took the floor.' },
      },
    });

    // Автор бита A → его активная цель проштампована turnCount-кадром 4 (не turnIndex 3).
    expect(next.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(4);
    // Молчавший B не тронут — застой у него копится (ротация инициативы).
    expect(next.state.scene.goals?.b?.[0]?.lastProgressTurn).toBe(0);
    // Источник не мутирован.
    expect(state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(0);
  });

  it('does not stamp goal progress when the delta carries no turnCount (frame unknown)', () => {
    // spokeDeltas без turnCount — не-turn/легаси дельта: кадр прогресса неизвестен, штамп пропускаем.
    const next = applyStoryMechanicsDelta({
      state: sceneWithGoals(),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 6 }] },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });
    // Цель сохраняет посевной штамп 0 (не проштампована).
    expect(next.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(0);
  });

  it('does not lower an existing progress stamp (monotonic max)', () => {
    const raised = applyStoryMechanicsDelta({
      state: sceneWithGoals(),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 6 }], turnCount: 6 },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });
    expect(raised.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(6);

    const replay = applyStoryMechanicsDelta({
      state: raised.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        // Меньший кадр (3) не должен понизить накопленный прогресс (6).
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 3 }], turnCount: 3 },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });
    expect(replay.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(6);
  });

  it('stamps only active goals (done goal keeps its stamp when its holder speaks)', () => {
    const doneState = applyStoryMechanicsDelta({
      state: sceneWithGoals(),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [
            { entityId: 'a', op: 'update', id: deriveStorySceneGoalId('продать сукно'), status: 'done' },
          ],
        },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });

    const spoke = applyStoryMechanicsDelta({
      state: doneState.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 9 }], turnCount: 9 },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });

    expect(spoke.state.scene.goals?.a?.[0]?.status).toBe('done');
    // done-цель НЕ продвигается — сохраняет исходный штамп 0, несмотря на turnCount 9.
    expect(spoke.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(0);
  });

  it('stamps a goal added in the same turn by the speaker (progress runs after goalDeltas)', () => {
    const next = applyStoryMechanicsDelta({
      state: sceneWithGoals(),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [{ entityId: 'a', op: 'add', id: 'goal-new', text: 'новая цель', since: 1 }],
          spokeDeltas: [{ entityId: 'a', turnIndex: 5 }],
          turnCount: 5,
        },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });

    const added = next.state.scene.goals?.a?.find((goal) => goal.id === 'goal-new');
    // Новая цель получает базовый штамп turnCount-кадра (5) и остаётся 5 после прогресса того же хода.
    expect(added?.lastProgressTurn).toBe(5);
  });

  // Finding 1 (ревью diff): re-add существующей цели тем же id НЕ должен терять накопленный
  // lastProgressTurn (иначе застой циклящейся цели обнуляется в 'неизвестно' → анти-луп ломается).
  it('preserves an accumulated lastProgressTurn when the same goal is re-added by a silent holder', () => {
    // Ход 1: A двигает свою цель (кадр 4).
    const moved = applyStoryMechanicsDelta({
      state: sceneWithGoals(),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 3 }], turnCount: 4 },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });
    expect(moved.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(4);

    // Ход 2: 9a повторно заявляет ту же цель A (op:'add', тот же id), но A В ЭТОТ ХОД МОЛЧИТ
    // (в spokeDeltas только B). Прогресс A не штампуется — значит перенос должен сохранить кадр 4.
    const reAdded = applyStoryMechanicsDelta({
      state: moved.state,
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [
            { entityId: 'a', op: 'add', id: deriveStorySceneGoalId('продать сукно'), text: 'продать сукно', since: 2 },
          ],
          spokeDeltas: [{ entityId: 'b', turnIndex: 5 }],
          turnCount: 6,
        },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });

    // lastProgressTurn A сохранён (4), не сброшен в undefined и не переписан на 6.
    expect(reAdded.state.scene.goals?.a?.[0]?.lastProgressTurn).toBe(4);
  });

  // Finding 3 (ревью diff): цель, добавленная ПО ХОДУ молчащему НПС, получает базовый lastProgressTurn
  // = turnCount появления, чтобы её застой начал считаться (иначе agenda-pressure по ней никогда не растёт).
  it('baselines a mid-scene goal added for a silent holder so its staleness accrues', () => {
    // Пустая сцена без посева целей; на ходу B добавляют цель НПС 'c', которого нет в spokeDeltas.
    const added = applyStoryMechanicsDelta({
      state: createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      }),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: {
          goalDeltas: [{ entityId: 'c', op: 'add', id: 'goal-c', text: 'цель C', since: 1 }],
          spokeDeltas: [{ entityId: 'b', turnIndex: 3 }],
          turnCount: 4,
        },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });

    const goalC = added.state.scene.goals?.c?.[0];
    // Базовый штамп = кадр появления (4), НЕ undefined — иначе застой навсегда «неизвестен».
    expect(goalC?.lastProgressTurn).toBe(4);

    // На последующем ходу застой по цели C растёт и виден agenda-хелперу.
    const agenda = computeStoryNpcAgenda({
      goals: added.state.scene.goals?.c ?? [],
      hasDrive: false,
      currentTurnCount: 7,
    });
    expect(agenda.turnsSinceGoalProgress).toBe(3);
  });

  it('is a no-op for a speaker who holds no goals (no goals map created)', () => {
    const next = applyStoryMechanicsDelta({
      state: createInitialStoryMechanicsState({
        projectSettings: storyProjectSettings(),
        sceneSetup: confirmedSceneSetup(),
      }),
      delta: {
        version: 1,
        stats: [],
        flags: [],
        scene: { spokeDeltas: [{ entityId: 'a', turnIndex: 3 }], turnCount: 4 },
        debug: { mechanicsUsed: ['scene'], rationale: '' },
      },
    });

    expect(next.state.scene.goals).toBeUndefined();
  });
});

describe('storyTurnsSinceLastSpoke', () => {
  it('returns null when spokeLog is undefined', () => {
    expect(storyTurnsSinceLastSpoke(undefined, 7, 'a')).toBeNull();
  });

  it('returns null when entityId is absent from a non-empty spokeLog', () => {
    expect(storyTurnsSinceLastSpoke({ b: 3 }, 7, 'a')).toBeNull();
  });

  it('computes turns elapsed since the last public output', () => {
    expect(storyTurnsSinceLastSpoke({ a: 3 }, 7, 'a')).toBe(4);
  });

  it('returns 0 when the NPC spoke on the current turn', () => {
    expect(storyTurnsSinceLastSpoke({ a: 5 }, 5, 'a')).toBe(0);
  });

  it('clamps to 0 when the beats window trimmed and current < last', () => {
    expect(storyTurnsSinceLastSpoke({ a: 9 }, 5, 'a')).toBe(0);
  });
});

describe('computeStoryNpcAgenda (B4/А0 autonomy)', () => {
  it('counts only active goals (done/dropped excluded)', () => {
    const agenda = computeStoryNpcAgenda({
      goals: [
        { id: 'g1', text: 'выгородить брата', status: 'active', since: 2 },
        { id: 'g2', text: 'найти письмо', status: 'active', since: 5 },
        { id: 'g3', text: 'старое дело', status: 'done', since: 0 },
        { id: 'g4', text: 'брошено', status: 'dropped', since: 1 },
      ],
      hasDrive: false,
    });

    expect(agenda).toEqual({ activeGoalCount: 2, hasDrive: false });
  });

  it('is empty (no pressure) when there are no active goals and no drive', () => {
    expect(
      computeStoryNpcAgenda({
        goals: [{ id: 'g1', text: 'сделано', status: 'done', since: 0 }],
        hasDrive: false,
      }),
    ).toEqual({ activeGoalCount: 0, hasDrive: false });
  });

  it('carries the drive flag independently of goals', () => {
    expect(computeStoryNpcAgenda({ goals: [], hasDrive: true })).toEqual({
      activeGoalCount: 0,
      hasDrive: true,
    });
  });

  it('omits turnsSinceGoalProgress without currentTurnCount (А0 back-compat)', () => {
    const agenda = computeStoryNpcAgenda({
      goals: [{ id: 'g1', text: 'цель', status: 'active', since: 0, lastProgressTurn: 0 }],
      hasDrive: false,
    });

    expect(agenda).toEqual({ activeGoalCount: 1, hasDrive: false });
    expect(agenda.turnsSinceGoalProgress).toBeUndefined();
  });

  it('А2: computes staleness of the most-neglected active goal on the turnCount scale', () => {
    const agenda = computeStoryNpcAgenda({
      goals: [
        { id: 'g1', text: 'свежая', status: 'active', since: 0, lastProgressTurn: 4 },
        { id: 'g2', text: 'запущенная', status: 'active', since: 0, lastProgressTurn: 1 },
      ],
      hasDrive: false,
      currentTurnCount: 6,
    });

    // max(6-4, 6-1) = 5 — самая запущенная нить задаёт давление.
    expect(agenda).toEqual({ activeGoalCount: 2, hasDrive: false, turnsSinceGoalProgress: 5 });
  });

  it('А2: ignores lastProgressTurn of done/dropped goals when computing staleness', () => {
    const agenda = computeStoryNpcAgenda({
      goals: [
        { id: 'g1', text: 'активная', status: 'active', since: 0, lastProgressTurn: 5 },
        { id: 'g2', text: 'закрытая давно', status: 'done', since: 0, lastProgressTurn: 0 },
      ],
      hasDrive: false,
      currentTurnCount: 7,
    });

    // Застой только по активной цели (7-5=2); закрытая (7-0=7) не участвует.
    expect(agenda.turnsSinceGoalProgress).toBe(2);
    expect(agenda.activeGoalCount).toBe(1);
  });

  it('А2: omits turnsSinceGoalProgress when active goals lack lastProgressTurn (old snapshot)', () => {
    const agenda = computeStoryNpcAgenda({
      goals: [{ id: 'g1', text: 'цель', status: 'active', since: 3 }],
      hasDrive: false,
      currentTurnCount: 9,
    });

    expect(agenda).toEqual({ activeGoalCount: 1, hasDrive: false });
    expect(agenda.turnsSinceGoalProgress).toBeUndefined();
  });

  it('А2: clamps staleness to 0 when the progress stamp is ahead of currentTurnCount', () => {
    const agenda = computeStoryNpcAgenda({
      goals: [{ id: 'g1', text: 'цель', status: 'active', since: 0, lastProgressTurn: 8 }],
      hasDrive: false,
      currentTurnCount: 5,
    });

    expect(agenda.turnsSinceGoalProgress).toBe(0);
  });
});

describe('resolveStoryScenePresent', () => {
  function scene(overrides: Partial<StoryMechanicsSceneState> = {}): StoryMechanicsSceneState {
    return {
      location: 'Кухня',
      participants: ['hero', 'roommate'],
      timeBlock: null,
      toneTags: [],
      objective: null,
      ...overrides,
    };
  }

  it('falls back to participants only when present is undefined (legacy snapshot)', () => {
    expect(resolveStoryScenePresent(scene())).toEqual(['hero', 'roommate']);
  });

  it('honors an explicit present subset', () => {
    expect(resolveStoryScenePresent(scene({ present: ['hero'] }))).toEqual(['hero']);
  });

  it('honors an explicit EMPTY present as «nobody in frame» rather than reverting to participants', () => {
    // Регрессия бага пульта: пустой present должен означать «никого», а не «вернуть всех участников».
    expect(resolveStoryScenePresent(scene({ present: [] }))).toEqual([]);
  });
});

describe('resolveStorySceneConcealedPresent (hidden presence / подслушивание)', () => {
  function scene(overrides: Partial<StoryMechanicsSceneState> = {}): StoryMechanicsSceneState {
    return {
      location: 'Кухня',
      participants: ['hero', 'roommate'],
      timeBlock: null,
      toneTags: [],
      objective: null,
      ...overrides,
    };
  }

  it('returns [] when scene.concealedPresent is undefined', () => {
    expect(resolveStorySceneConcealedPresent(scene())).toEqual([]);
  });

  it('returns [] when scene.concealedPresent is an empty array', () => {
    expect(resolveStorySceneConcealedPresent(scene({ concealedPresent: [] }))).toEqual([]);
  });

  it('filters out a concealed id that is no longer in the effective present (defensive re-filter on read)', () => {
    // Сырой сценовый объект (не обязательно продукт mergeStorySceneState — например, старый снапшот
    // до гигиены мёржа, или собранный руками): concealedPresent держит 'roommate', которой уже нет
    // в present. Резолвер обязан отфильтровать её сам, не полагаясь только на гигиену мёржа.
    const raw = scene({ present: ['hero'], concealedPresent: ['hero', 'roommate'] });

    expect(resolveStorySceneConcealedPresent(raw)).toEqual(['hero']);
  });

  it('falls back to participants when scene.present is undefined', () => {
    // present не задан (легаси-снапшот) → resolveStoryScenePresent откатывается на participants,
    // где 'roommate' есть — значит скрытая 'roommate' должна пройти фильтр.
    const raw = scene({ participants: ['hero', 'roommate'], concealedPresent: ['roommate'] });

    expect(raw.present).toBeUndefined();
    expect(resolveStorySceneConcealedPresent(raw)).toEqual(['roommate']);
  });
});

function storyProjectSettings(): StoryProjectSettings {
  return {
    genre: 'slice-of-life',
    premise: 'A grounded morning routine.',
    tone: 'Warm and observant.',
    playerRole: 'The protagonist.',
    narration: 'second-person',
    choicesPerTurn: 3,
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
