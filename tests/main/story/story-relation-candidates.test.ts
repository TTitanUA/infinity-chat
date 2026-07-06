import { describe, expect, it } from 'vitest';
import {
  buildStoryRelationCandidates,
  buildStoryRelationFactsByEntityId,
  buildStorySceneRelationFacts,
  formatStoryRelationObjectiveText,
  selectStoryNonThemeRelationRows,
  type StoryObjectiveRelation,
} from '@main/story/story-relation-candidates';
import { reachPrivate, reachSharedWith, reachWorldKnown } from '@shared/story-knowledge-reach';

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
    summary: null,
    reach: reachWorldKnown(),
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

  it('scopes a private relation to its source-holder, NOT the target (no secret-about-self leak)', () => {
    // Регресс на протечку: секрет «Анна → Макс» доходит только до source-холдера Анны, даже когда цель
    // Макс тоже present. Раньше сюда шли ОБЕ стороны и цель Макс видела секрет о себе с 1-го хода.
    const candidates = buildStoryRelationCandidates({
      relations: [relation({ reach: reachPrivate() })],
      holderEntityIds: ['anna', 'max'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@anna', text: 'Анна → Макс: бывшие', subjectEntityId: 'anna', secret: true },
    ]);
  });

  it('reach.holders extends a private relation to a third party, but never auto-includes the target', () => {
    // «Ольга тайно подозревает Эльзу», о секрете знает ещё Макс (reach.holders=[max]). Секрет видят
    // source-холдер Анна и явный holder Макс; цель Макс… нет — цель тут ghost, она не holder и не видит.
    const candidates = buildStoryRelationCandidates({
      relations: [
        relation({
          reach: reachSharedWith(['max']),
          sourceEntityId: 'anna',
          targetEntityId: 'ghost',
        }),
      ],
      holderEntityIds: ['anna', 'max', 'ghost'],
      labelOf,
    });

    expect(candidates).toEqual([
      { id: 'r1@anna', text: 'Анна → Призрак: бывшие', subjectEntityId: 'anna', secret: true },
      { id: 'r1@max', text: 'Анна → Призрак: бывшие', subjectEntityId: 'max', secret: true },
    ]);
  });

  it('scopes a private relation only to the present holder side, flagged secret', () => {
    // Тайная влюблённость Макса: секрет доходит только до Макса (его сторона present-холдер).
    const candidates = buildStoryRelationCandidates({
      relations: [
        relation({ reach: reachPrivate(), sourceEntityId: 'max', targetEntityId: 'ghost' }),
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
          relation({ reach: reachPrivate(), sourceEntityId: 'anna', targetEntityId: 'ghost' }),
        ],
        holderEntityIds: ['max'],
        labelOf,
      }),
    ).toEqual([]);
  });

  it('collapses a private self-relation to a single secret holder candidate', () => {
    const candidates = buildStoryRelationCandidates({
      relations: [
        relation({ reach: reachPrivate(), sourceEntityId: 'anna', targetEntityId: 'anna' }),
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

describe('buildStorySceneRelationFacts', () => {
  const sceneEntityIds = new Set(['anna', 'max']);

  it('emits a non-private relation touching the scene as a guaranteed fact line', () => {
    expect(
      buildStorySceneRelationFacts({ relations: [relation()], sceneEntityIds, labelOf }),
    ).toEqual(['Анна → Макс: бывшие']);
  });

  it('includes a relation when only one side is in the scene (e.g. an absent sister)', () => {
    expect(
      buildStorySceneRelationFacts({
        relations: [relation({ targetEntityId: 'ghost' })],
        sceneEntityIds,
        labelOf,
      }),
    ).toEqual(['Анна → Призрак: бывшие']);
  });

  it('excludes private (secret) relations from the common-knowledge fact block', () => {
    expect(
      buildStorySceneRelationFacts({
        relations: [relation({ reach: reachPrivate() })],
        sceneEntityIds,
        labelOf,
      }),
    ).toEqual([]);
  });

  it('drops relations that touch no scene entity', () => {
    expect(
      buildStorySceneRelationFacts({
        relations: [relation({ sourceEntityId: 'ghost', targetEntityId: 'stranger' })],
        sceneEntityIds,
        labelOf,
      }),
    ).toEqual([]);
  });

  it('deduplicates identical fact lines', () => {
    expect(
      buildStorySceneRelationFacts({
        relations: [relation(), relation({ id: 'r2' })],
        sceneEntityIds,
        labelOf,
      }),
    ).toEqual(['Анна → Макс: бывшие']);
  });
});

describe('buildStoryRelationFactsByEntityId', () => {
  const sceneEntityIds = new Set(['anna', 'max', 'ghost']);
  const isCharacter = (id: string): boolean => id !== 'base';

  it('scopes facts per viewer to relations where the viewer is a party', () => {
    const byViewer = buildStoryRelationFactsByEntityId({
      relations: [
        relation({ id: 'r1', sourceEntityId: 'anna', targetEntityId: 'max' }),
        relation({
          id: 'r2',
          sourceEntityId: 'max',
          targetEntityId: 'ghost',
          relationType: 'друзья',
        }),
      ],
      viewerEntityIds: ['anna', 'max', 'ghost'],
      sceneEntityIds,
      labelOf,
      isCharacter,
    });

    expect(byViewer.get('anna')).toEqual(['Анна → Макс: бывшие']);
    expect(byViewer.get('max')).toEqual(['Анна → Макс: бывшие', 'Макс → Призрак: друзья']);
    expect(byViewer.get('ghost')).toEqual(['Макс → Призрак: друзья']);
  });

  it('does not leak a relation between two others to an uninvolved viewer (№ 9 fix)', () => {
    const byViewer = buildStoryRelationFactsByEntityId({
      relations: [relation({ sourceEntityId: 'anna', targetEntityId: 'ghost' })],
      viewerEntityIds: ['max'],
      sceneEntityIds,
      labelOf,
      isCharacter,
    });

    // Макс не сторона связи Анна↔Призрак → раньше она летела всем НПС, теперь её у него нет.
    expect(byViewer.get('max')).toEqual([]);
  });

  it('excludes relations to non-character entities (locations/groups are noise)', () => {
    const byViewer = buildStoryRelationFactsByEntityId({
      relations: [
        relation({ sourceEntityId: 'anna', targetEntityId: 'base', relationType: 'живёт в' }),
      ],
      viewerEntityIds: ['anna'],
      sceneEntityIds: new Set(['anna', 'base']),
      labelOf,
      isCharacter,
    });

    expect(byViewer.get('anna')).toEqual([]);
  });

  it('keeps the public-only channel: a private relation is excluded even for a party', () => {
    const byViewer = buildStoryRelationFactsByEntityId({
      relations: [relation({ reach: reachPrivate() })],
      viewerEntityIds: ['anna'],
      sceneEntityIds,
      labelOf,
      isCharacter,
    });

    // Секреты идут отдельным per-holder каналом (кандидаты), не в общий факт-блок.
    expect(byViewer.get('anna')).toEqual([]);
  });
});

describe('selectStoryNonThemeRelationRows', () => {
  const kinds: Record<string, string> = {
    anna: 'character',
    max: 'character',
    'rule-1': 'rule',
    'quest-1': 'quest',
    'species-1': 'species',
    'magic-1': 'magic-system',
    base: 'location',
  };
  const kindIdOf = (id: string): string | undefined => kinds[id];

  it('drops relations where either side is a rule/quest/species/magic-system theme entity, keeps the rest', () => {
    const rows = [
      { source_entity_id: 'anna', target_entity_id: 'max' },
      { source_entity_id: 'rule-1', target_entity_id: 'anna' },
      { source_entity_id: 'anna', target_entity_id: 'quest-1' },
      { source_entity_id: 'species-1', target_entity_id: 'base' },
      { source_entity_id: 'anna', target_entity_id: 'magic-1' },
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
