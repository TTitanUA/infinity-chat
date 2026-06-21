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
    visibility: 'assistant-visible',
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
  it('emits one shared general candidate (no subject scope) for a non-private relation', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [relation()],
      holderEntityIds: ['anna', 'max'],
      labelOf,
    });

    // Не-приватная связь — общее канон-знание: один кандидат без subjectEntityId/secret, виден всем.
    expect(candidates).toEqual([{ id: 'r1', text: 'Анна → Макс: бывшие' }]);
  });

  it('makes a non-private relation common knowledge even when no party is a present holder', () => {
    // Ключевой кейс жалобы: «у Артёма есть сестра» — связь, в которой присутствующий НПС не сторона,
    // всё равно должна доходить до него как общий факт мира.
    const candidates = buildStoryRelationCandidates({
      relations: [relation({ sourceEntityId: 'anna', targetEntityId: 'ghost' })],
      holderEntityIds: ['max'],
      labelOf,
    });

    expect(candidates).toEqual([{ id: 'r1', text: 'Анна → Призрак: бывшие' }]);
  });

  it('emits a private relation as a secret candidate to each present holder party', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [relation({ visibility: 'private' })],
      holderEntityIds: ['anna', 'max'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@anna', text: 'Анна → Макс: бывшие', subjectEntityId: 'anna', secret: true },
      { id: 'r1@max', text: 'Анна → Макс: бывшие', subjectEntityId: 'max', secret: true },
    ]);
  });

  it('scopes a private relation only to the present holder side, flagged secret', () => {
    // Тайная влюблённость Макса: секрет доходит только до Макса (его сторона present-холдер).
    const candidates = buildStoryRelationCandidates({
      relations: [
        relation({ visibility: 'private', sourceEntityId: 'max', targetEntityId: 'ghost' }),
      ],
      holderEntityIds: ['max'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@max', text: 'Макс → Призрак: бывшие', subjectEntityId: 'max', secret: true },
    ]);
  });

  it('drops a private relation with no present holder party (secret has no owner)', () => {
    expect(
      buildStoryRelationCandidates({
        relations: [
          relation({ visibility: 'private', sourceEntityId: 'anna', targetEntityId: 'ghost' }),
        ],
        holderEntityIds: ['max'],
        labelOf,
      }),
    ).toEqual([]);
  });

  it('collapses a private self-relation to a single secret holder candidate', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [
        relation({ visibility: 'private', sourceEntityId: 'anna', targetEntityId: 'anna' }),
      ],
      holderEntityIds: ['anna'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@anna', text: 'Анна → Анна: бывшие', subjectEntityId: 'anna', secret: true },
    ]);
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
