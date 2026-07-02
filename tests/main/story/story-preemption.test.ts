import { describe, expect, it } from 'vitest';
import {
  computeStoryPreemptionNudge,
  STORY_PREEMPTION_MIN_STALENESS,
} from '@main/story/story-preemption';
import type { StoryActiveNpc } from '@main/story/story-v2-planner';

function npc(overrides: Partial<StoryActiveNpc> & { entityId: string }): StoryActiveNpc {
  return {
    label: overrides.entityId,
    ...overrides,
  };
}

function agenda(turnsSinceGoalProgress?: number): StoryActiveNpc['agenda'] {
  return {
    activeGoalCount: 1,
    hasDrive: false,
    ...(turnsSinceGoalProgress === undefined ? {} : { turnsSinceGoalProgress }),
  };
}

describe('computeStoryPreemptionNudge (B4/А3 soft preemption)', () => {
  it('returns null when no silent NPC is boiling', () => {
    const result = computeStoryPreemptionNudge({
      presentNpcs: [
        npc({ entityId: 'a', agenda: agenda(0) }),
        npc({ entityId: 'b', agenda: agenda(1) }), // < порога, не дотягивает
      ],
      reactorEntityIds: [],
      danglingQuestionEntityIds: [],
    });

    expect(result).toBeNull();
  });

  it('flags a silent NPC whose goal staleness reached the threshold (reason=agenda)', () => {
    const result = computeStoryPreemptionNudge({
      presentNpcs: [npc({ entityId: 'dorn', label: 'Дорн', agenda: agenda(STORY_PREEMPTION_MIN_STALENESS) })],
      reactorEntityIds: [],
      danglingQuestionEntityIds: [],
    });

    expect(result).toEqual({ entityId: 'dorn', label: 'Дорн', reason: 'agenda' });
  });

  it('flags a dangling question even below the staleness threshold (reason=question)', () => {
    const result = computeStoryPreemptionNudge({
      presentNpcs: [npc({ entityId: 'pembrok', label: 'Пемброк', agenda: agenda(0) })],
      reactorEntityIds: [],
      danglingQuestionEntityIds: ['pembrok'],
    });

    expect(result).toEqual({ entityId: 'pembrok', label: 'Пемброк', reason: 'question' });
  });

  it('never flags an NPC who got the floor this turn (reactor excluded)', () => {
    const result = computeStoryPreemptionNudge({
      // Дорн реально сходил в этот ход — даже с высоким застоем/повисшим вопросом его не подсвечиваем.
      presentNpcs: [npc({ entityId: 'dorn', label: 'Дорн', agenda: agenda(9) })],
      reactorEntityIds: ['dorn'],
      danglingQuestionEntityIds: ['dorn'],
    });

    expect(result).toBeNull();
  });

  it('prefers a dangling question over a higher-staleness agenda', () => {
    const result = computeStoryPreemptionNudge({
      presentNpcs: [
        npc({ entityId: 'stale', label: 'Застой', agenda: agenda(7) }),
        npc({ entityId: 'asker', label: 'Спросил', agenda: agenda(2) }),
      ],
      reactorEntityIds: [],
      danglingQuestionEntityIds: ['asker'],
    });

    expect(result?.entityId).toBe('asker');
    expect(result?.reason).toBe('question');
  });

  it('among agenda candidates picks the most-neglected (highest staleness)', () => {
    const result = computeStoryPreemptionNudge({
      presentNpcs: [
        npc({ entityId: 'mild', label: 'Мягкий', agenda: agenda(2) }),
        npc({ entityId: 'boiling', label: 'Кипит', agenda: agenda(5) }),
      ],
      reactorEntityIds: [],
      danglingQuestionEntityIds: [],
    });

    expect(result?.entityId).toBe('boiling');
    expect(result?.reason).toBe('agenda');
  });

  it('ignores an NPC with no agenda staleness and no dangling question', () => {
    const result = computeStoryPreemptionNudge({
      presentNpcs: [npc({ entityId: 'a', label: 'А' })], // agenda undefined
      reactorEntityIds: [],
      danglingQuestionEntityIds: [],
    });

    expect(result).toBeNull();
  });
});
