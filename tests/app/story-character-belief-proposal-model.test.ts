import { describe, expect, it } from 'vitest';
import {
  createCharacterBeliefProposal,
  describeBeliefVerdict,
  type BeliefTargetEntity,
} from '@features/story/story-character-belief-proposal-model';
import type { CharacterBeliefPatchToolCall } from '@features/story/story-character-assistant-tools';

const targets: BeliefTargetEntity[] = [
  { id: 'maks', label: 'Макс', refSlug: 'CH_MAKS_2', name: 'Макс', attributes: { age: '15 лет' } },
  { id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_2', name: 'Алина', attributes: {} },
];

function toolCall(overrides: Partial<CharacterBeliefPatchToolCall> = {}): CharacterBeliefPatchToolCall {
  return {
    aboutAttribute: null,
    belief: 'Макс — лидер компании, ему можно доверять.',
    confidence: 0.7,
    summary: 'Мнение о Максе.',
    target: 'CH_MAKS_2',
    ...overrides,
  };
}

describe('createCharacterBeliefProposal', () => {
  it('resolves the target by ref and keeps a free-text belief as unlinked', () => {
    const proposal = createCharacterBeliefProposal(toolCall(), targets);

    expect(proposal).toMatchObject({
      targetEntityId: 'maks',
      targetLabel: 'Макс',
      aboutAttribute: null,
      belief: 'Макс — лидер компании, ему можно доверять.',
      confidence: 0.7,
      verdict: 'unlinked',
    });
  });

  it('verdicts an attribute-pinned belief against the target truth (false belief allowed)', () => {
    const proposal = createCharacterBeliefProposal(
      toolCall({ target: 'Макс', aboutAttribute: 'age', belief: 'Максу около тридцати.' }),
      targets,
    );

    // Truth age='15 лет' vs «около тридцати» → no overlap → wrong, but persists as-is.
    expect(proposal?.aboutAttribute).toBe('age');
    expect(proposal?.verdict).toBe('wrong');
    expect(proposal?.belief).toBe('Максу около тридцати.');
  });

  it('drops a belief whose target does not resolve or whose text is empty', () => {
    expect(createCharacterBeliefProposal(toolCall({ target: 'Тень' }), targets)).toBeNull();
    expect(createCharacterBeliefProposal(toolCall({ belief: '   ' }), targets)).toBeNull();
  });

  it('describes verdicts and hides unlinked', () => {
    expect(describeBeliefVerdict('correct')).toBe('верно');
    expect(describeBeliefVerdict('wrong')).toBe('неверно');
    expect(describeBeliefVerdict('partial')).toBe('частично');
    expect(describeBeliefVerdict('unlinked')).toBeNull();
  });
});
