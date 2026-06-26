import { describe, expect, it } from 'vitest';
import {
  buildDraftBeliefExtractionPrompt,
  parseDraftBeliefCandidates,
  type DraftBeliefRosterEntry,
} from '@features/story/story-draft-belief-extraction';

const roster: DraftBeliefRosterEntry[] = [
  { id: 'artem', label: 'Артём', refSlug: 'CH_ARTEM', name: 'Артём', attributes: { role: 'главный герой' } },
  { id: 'maks', label: 'Макс', refSlug: 'CH_MAKS', name: 'Макс', attributes: { age: '15 лет' } },
];

describe('parseDraftBeliefCandidates', () => {
  it('resolves holder/target, verdicts attribute-pinned beliefs, and keeps provenance', () => {
    const raw = JSON.stringify({
      beliefs: [
        {
          holder: 'CH_ARTEM',
          target: 'Макс',
          aboutAttribute: 'age',
          belief: 'Артём думает, что Максу около тридцати.',
          confidence: 0.7,
          source: 'В главе 2 Артём называет Макса «взрослым».',
        },
        {
          holder: 'Макс',
          target: 'Артём',
          aboutAttribute: null,
          belief: 'Макс считает Артёма слабаком.',
          confidence: 0.8,
          source: 'Сцена у реки.',
        },
      ],
    });

    const candidates = parseDraftBeliefCandidates(raw, roster);

    expect(candidates).toHaveLength(2);
    expect(candidates[0]).toMatchObject({
      holderEntityId: 'artem',
      targetEntityId: 'maks',
      aboutAttribute: 'age',
      verdict: 'wrong', // truth '15 лет' vs «двадцать»
      provenance: 'В главе 2 Артём называет Макса «взрослым».',
    });
    expect(candidates[1]).toMatchObject({
      holderEntityId: 'maks',
      targetEntityId: 'artem',
      aboutAttribute: null,
      verdict: 'unlinked',
    });
  });

  it('drops unresolved/self beliefs and dedups by holder→target→attribute', () => {
    const raw = JSON.stringify({
      beliefs: [
        { holder: 'Артём', target: 'Тень', belief: 'x' },
        { holder: 'Макс', target: 'Макс', belief: 'y' },
        { holder: 'CH_ARTEM', target: 'CH_MAKS', aboutAttribute: 'age', belief: 'первое' },
        { holder: 'Артём', target: 'Макс', aboutAttribute: 'age', belief: 'дубль того же ключа' },
      ],
    });

    const candidates = parseDraftBeliefCandidates(raw, roster);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.belief).toBe('первое');
  });
});

describe('buildDraftBeliefExtractionPrompt', () => {
  it('includes the roster refs and the draft body', () => {
    const prompt = buildDraftBeliefExtractionPrompt({
      draftMarkdown: 'Артём и Макс встретились у реки.',
      roster,
    });

    expect(prompt).toContain('CH_ARTEM');
    expect(prompt).toContain('CH_MAKS');
    expect(prompt).toContain('Артём и Макс встретились у реки.');
  });

  it('marks an empty draft explicitly', () => {
    expect(buildDraftBeliefExtractionPrompt({ draftMarkdown: '   ', roster })).toContain(
      '(черновик пуст)',
    );
  });

  it('scopes the holder when a holderLabel is given', () => {
    const prompt = buildDraftBeliefExtractionPrompt({
      draftMarkdown: 'x',
      roster,
      holderLabel: 'Артём',
    });

    expect(prompt).toContain('УБЕЖДЕНИЯ персонажа «Артём»');
    expect(prompt).toContain('holder ВСЕГДА = «Артём»');
  });
});
