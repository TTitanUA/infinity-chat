import { describe, expect, it } from 'vitest';
import {
  classifyBeliefVsTruth,
  whoKnows,
  type StoryBeliefStateLike,
} from '@shared/story-belief-truth';

describe('classifyBeliefVsTruth', () => {
  // Truth stems (prefix-5): капит, торго, корабл.
  const target = { attributes: { role: 'капитан торгового корабля', age: '42' } };

  it('returns unlinked when the belief is not pinned to an attribute', () => {
    expect(
      classifyBeliefVsTruth({ summary: 'он капитан', confidence: 0.9 }, target),
    ).toBe('unlinked');
  });

  it('returns unlinked when the target has no such attribute value', () => {
    expect(
      classifyBeliefVsTruth(
        { aboutAttribute: 'fears', summary: 'боится воды', confidence: 0.9 },
        target,
      ),
    ).toBe('unlinked');
  });

  it('returns unlinked when confidence is below the assessment floor', () => {
    expect(
      classifyBeliefVsTruth(
        { aboutAttribute: 'role', summary: 'возможно капитан', confidence: 0.1 },
        target,
      ),
    ).toBe('unlinked');
  });

  it('returns correct when the belief overlaps the truth strongly', () => {
    expect(
      classifyBeliefVsTruth(
        {
          aboutAttribute: 'role',
          summary: 'он капитан торгового корабля, ведёт команду',
          confidence: 0.8,
        },
        target,
      ),
    ).toBe('correct');
  });

  it('matches across Russian inflection via prefix stemming', () => {
    // "корабле" (prepositional) stems to the same "корабл" as the truth's "корабля".
    expect(
      classifyBeliefVsTruth(
        { aboutAttribute: 'role', summary: 'капитан на торговом корабле', confidence: 0.8 },
        target,
      ),
    ).toBe('correct');
  });

  it('returns partial when the belief overlaps the truth weakly', () => {
    // Matches only "капит" of {капит, торго, корабл} → 1/3.
    expect(
      classifyBeliefVsTruth(
        { aboutAttribute: 'role', summary: 'он какой-то капитан', confidence: 0.8 },
        target,
      ),
    ).toBe('partial');
  });

  it('returns wrong when the belief shares nothing with the truth', () => {
    expect(
      classifyBeliefVsTruth(
        { aboutAttribute: 'role', summary: 'обычный пекарь из деревни', confidence: 0.8 },
        target,
      ),
    ).toBe('wrong');
  });

  it('honors a custom correct threshold', () => {
    // "капитан корабля" matches 2 of 3 truth stems → overlap ≈ 0.67.
    const belief = {
      aboutAttribute: 'role',
      summary: 'он капитан корабля',
      confidence: 0.8,
    };

    expect(classifyBeliefVsTruth(belief, target)).toBe('correct');
    expect(classifyBeliefVsTruth(belief, target, { correctThreshold: 0.8 })).toBe('partial');
  });
});

describe('whoKnows', () => {
  const states: StoryBeliefStateLike[] = [
    {
      holderEntityId: 'h-correct',
      targetEntityId: 't',
      kind: 'belief',
      value: { aboutAttribute: 'role', summary: 'он капитан корабля', confidence: 0.8 },
    },
    {
      holderEntityId: 'h-wrong',
      targetEntityId: 't',
      kind: 'belief',
      value: { aboutAttribute: 'role', summary: 'он деревенский пекарь', confidence: 0.8 },
    },
    {
      holderEntityId: 'h-other-attr',
      targetEntityId: 't',
      kind: 'belief',
      value: { aboutAttribute: 'age', summary: 'он капитан корабля', confidence: 0.8 },
    },
    {
      holderEntityId: 'h-other-target',
      targetEntityId: 'other',
      kind: 'belief',
      value: { aboutAttribute: 'role', summary: 'он капитан корабля', confidence: 0.8 },
    },
    {
      holderEntityId: 'h-sentiment',
      targetEntityId: 't',
      kind: 'sentiment',
      value: { aboutAttribute: 'role', summary: 'он капитан корабля', confidence: 0.8 },
    },
  ];

  it('lists only holders with a correct belief about the given target attribute', () => {
    expect(
      whoKnows({
        attributeKey: 'role',
        targetEntityId: 't',
        targetAttributes: { role: 'капитан корабля' },
        states,
      }),
    ).toEqual(['h-correct']);
  });

  it('returns an empty list when nobody knows', () => {
    expect(
      whoKnows({
        attributeKey: 'role',
        targetEntityId: 'nobody',
        targetAttributes: { role: 'капитан корабля' },
        states,
      }),
    ).toEqual([]);
  });

  it('dedupes holders across multiple correct beliefs', () => {
    expect(
      whoKnows({
        attributeKey: 'role',
        targetEntityId: 't',
        targetAttributes: { role: 'капитан корабля' },
        states: [...states, states[0]!],
      }),
    ).toEqual(['h-correct']);
  });
});
