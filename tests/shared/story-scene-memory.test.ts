import { describe, expect, it } from 'vitest';
import {
  formatStoryCandidateLine,
  storyCandidateSchema,
  storyNpcPublicOutputSchema,
  storyPlannerOutputSchema,
} from '@shared/story-scene-memory';

describe('story candidate line', () => {
  it('formats a self-contained `[kind:id] text` line', () => {
    const candidate = storyCandidateSchema.parse({
      id: '412',
      kind: 'mem',
      subjectEntityId: 'anna',
      text: 'Анна → Макс: не доверяет после ссоры у фонтана',
    });

    expect(formatStoryCandidateLine(candidate)).toBe(
      '[mem:412] Анна → Макс: не доверяет после ссоры у фонтана',
    );
  });

  it('rejects an unknown candidate kind', () => {
    expect(() =>
      storyCandidateSchema.parse({ id: '1', kind: 'secret', text: 'leak' }),
    ).toThrow();
  });
});

describe('npc public output (firewall contract)', () => {
  it('normalizes omitted fields to null and keeps the strict key set', () => {
    const output = storyNpcPublicOutputSchema.parse({
      entityId: 'anna',
      line: 'Я тебя помню.',
    });

    expect(output).toEqual({
      entityId: 'anna',
      action: null,
      line: 'Я тебя помню.',
      visibleEmotion: null,
    });
  });

  it('rejects semi-private fields that would breach the firewall', () => {
    expect(() =>
      storyNpcPublicOutputSchema.parse({
        entityId: 'anna',
        line: 'Я тебя помню.',
        publicIntent: 'manipulate the player',
      }),
    ).toThrow();
  });
});

describe('planner output (DAG contract)', () => {
  it('defaults dependsOn to an empty list and beatHint to null', () => {
    const planner = storyPlannerOutputSchema.parse({
      dag: [{ npcEntityId: 'anna' }, { npcEntityId: 'max', dependsOn: ['anna'], initiative: true }],
    });

    expect(planner).toEqual({
      dag: [
        { npcEntityId: 'anna', dependsOn: [] },
        { npcEntityId: 'max', dependsOn: ['anna'], initiative: true },
      ],
      beatHint: null,
    });
  });

  it('rejects unknown top-level planner keys', () => {
    expect(() =>
      storyPlannerOutputSchema.parse({ dag: [], focusActors: ['anna'] }),
    ).toThrow();
  });
});
