import { describe, expect, it } from 'vitest';
import {
  buildStoryRelationCandidates,
  formatStoryRelationObjectiveText,
  selectStoryNonThemeRelationRows,
  type StoryObjectiveRelation,
} from '@main/story/story-relation-candidates';

const LABELS: Record<string, string> = {
  anna: 'Анна',
  max: 'Макс',
  ghost: 'Призрак',
};

const labelOf = (id: string): string => LABELS[id] ?? id;

function relation(overrides: Partial<StoryObjectiveRelation> = {}): StoryObjectiveRelation {
  return {
    id: 'r1',
    sourceEntityId: 'anna',
    targetEntityId: 'max',
    relationType: 'бывшие',
    strength: 40,
    summary: null,
    ...overrides,
  };
}

describe('formatStoryRelationObjectiveText', () => {
  it('formats the objective layer with labels and type, omitting the raw strength number', () => {
    expect(formatStoryRelationObjectiveText(relation(), labelOf)).toBe('Анна → Макс: бывшие');
  });

  it('appends the objective summary when present', () => {
    expect(
      formatStoryRelationObjectiveText(relation({ summary: 'Расстались год назад' }), labelOf),
    ).toBe('Анна → Макс: бывшие — Расстались год назад');
  });

  it('returns empty string when relation type is blank', () => {
    expect(formatStoryRelationObjectiveText(relation({ relationType: '   ' }), labelOf)).toBe('');
  });
});

describe('buildStoryRelationCandidates', () => {
  it('scopes one candidate per holder-party with distinct ids and the shared objective text', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [relation()],
      holderEntityIds: ['anna', 'max'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@anna', text: 'Анна → Макс: бывшие', subjectEntityId: 'anna' },
      { id: 'r1@max', text: 'Анна → Макс: бывшие', subjectEntityId: 'max' },
    ]);
  });

  it('emits only the holder side when the other party is not a holder', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [relation({ sourceEntityId: 'anna', targetEntityId: 'ghost' })],
      holderEntityIds: ['anna'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@anna', text: 'Анна → Призрак: бывшие', subjectEntityId: 'anna' },
    ]);
  });

  it('omits relations where neither party is an active holder', () => {
    expect(
      buildStoryRelationCandidates({
        relations: [relation({ sourceEntityId: 'anna', targetEntityId: 'ghost' })],
        holderEntityIds: ['max'],
        labelOf,
      }),
    ).toEqual([]);
  });

  it('collapses a self-relation to a single holder candidate', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [relation({ sourceEntityId: 'anna', targetEntityId: 'anna' })],
      holderEntityIds: ['anna'],
      labelOf,
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.subjectEntityId).toBe('anna');
  });

  it('skips relations whose objective text is empty', () => {
    expect(
      buildStoryRelationCandidates({
        relations: [relation({ relationType: '' })],
        holderEntityIds: ['anna', 'max'],
        labelOf,
      }),
    ).toEqual([]);
  });
});

describe('selectStoryNonThemeRelationRows', () => {
  const kinds: Record<string, string> = {
    anna: 'character',
    max: 'character',
    'rule-1': 'rule',
    'quest-1': 'quest',
    base: 'location',
  };
  const kindIdOf = (id: string): string | undefined => kinds[id];

  it('drops relations where either side is a rule/quest theme entity, keeps the rest', () => {
    const rows = [
      { source_entity_id: 'anna', target_entity_id: 'max' },
      { source_entity_id: 'rule-1', target_entity_id: 'anna' },
      { source_entity_id: 'anna', target_entity_id: 'quest-1' },
      { source_entity_id: 'max', target_entity_id: 'base' },
    ];

    expect(selectStoryNonThemeRelationRows(rows, kindIdOf)).toEqual([
      { source_entity_id: 'anna', target_entity_id: 'max' },
      { source_entity_id: 'max', target_entity_id: 'base' },
    ]);
  });

  it('keeps a relation whose endpoint kind is unknown (back-compat, no false drops)', () => {
    const rows = [{ source_entity_id: 'anna', target_entity_id: 'stranger' }];

    expect(selectStoryNonThemeRelationRows(rows, kindIdOf)).toEqual(rows);
  });
});
