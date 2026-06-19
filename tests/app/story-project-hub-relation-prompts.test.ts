import { describe, expect, it } from 'vitest';
import {
  STORY_RELATIONS_NORMALIZE_TOOL_NAME,
  createRelationCandidateSearchSystemPrompt,
  createRelationCandidateValidationSystemPrompt,
  createRelationProfileNormalizationSystemPrompt,
  createRelationProfileProseSystemPrompt,
  formatExistingRelationsForPrompt,
} from '@features/story/story-project-hub-relation-prompts';
import { getRelationToolConfig } from '@features/story/story-project-hub-relation-tools';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
} from '@features/story/story-project-hub-map-model';
import type { RelationExtractionCandidate } from '@features/story/story-relation-ai-tools';

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайный ход.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const relation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-05-18T07:52:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'место каникул',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 45,
  targetEntityId: 'location-house',
  updatedAt: '2026-05-18T07:52:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const candidate = (
  overrides: Partial<RelationExtractionCandidate> = {},
): RelationExtractionCandidate => ({
  evidence: 'Ника живет летом в доме.',
  id: 'candidate-1',
  label: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место каникул',
  name: 'место каникул',
  relationType: 'место каникул',
  sourceEntityId: 'character-nika',
  sourceLabel: 'Ника (CH_NIKA_1)',
  sourceRefSlug: 'CH_NIKA_1',
  strength: 45,
  targetEntityId: 'location-house',
  targetLabel: 'Дом (LOC_HOUSE_1)',
  targetRefSlug: 'LOC_HOUSE_1',
  ...overrides,
});

describe('story-project-hub-relation-prompts', () => {
  it('builds scout prompts with the selected relation tool matrix and refSlug directory', () => {
    const nika = storyEntity();
    const family = storyEntity({
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья',
      refSlug: 'GR_FAMILY_1',
    });
    const prompt = createRelationCandidateSearchSystemPrompt({
      categoryId: 'group_membership_audit',
      draftMarkdown: 'Ника действует вместе с семьей.',
      entities: [nika, family],
      project: { title: 'Тихий город' },
      relationTool: getRelationToolConfig('groups'),
      relations: [],
    });

    expect(prompt).toContain('Категория прохода: group_membership_audit');
    expect(prompt).toContain('Матрица персонаж ↔ группа для проверки');
    expect(prompt).toContain('Ника (CH_NIKA_1)');
    expect(prompt).toContain('refSlug=GR_FAMILY_1');
    expect(prompt).toContain('персонаж ↔ группа или группа ↔ группа, без локаций');
    expect(prompt).not.toContain('id=character-nika');
  });

  it('builds validation prompts with scout results, JSON tool name and existing relations', () => {
    const nika = storyEntity();
    const house = storyEntity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом',
      refSlug: 'LOC_HOUSE_1',
    });
    const prompt = createRelationCandidateValidationSystemPrompt({
      draftMarkdown: 'Ника живет в доме.',
      entities: [nika, house],
      project: { title: 'Тихий город' },
      relationTool: getRelationToolConfig('entity-locations'),
      relations: [
        relation(),
        relation({
          id: 'relation-missing-target',
          targetEntityId: 'missing-location',
        }),
      ],
      scoutResults: [
        {
          content: 'KEEP Ника -> Дом: место каникул',
          id: 'entity_location_relations',
          message: 'Ищу привязки персонажей и групп к локациям.',
          sendMessage: 'Найди связи персонажей и групп с локациями.',
        },
      ],
    });

    expect(prompt).toContain('"tool": "relations.validate_candidates"');
    expect(prompt).toContain('Категории проходов этого запуска: entity_location_relations');
    expect(prompt).toContain('Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место каникул');
    expect(prompt).toContain('relationType описывает тип связи, а не имена или роли участников');
    expect(prompt).toContain('## entity_location_relations');
    expect(prompt).not.toContain('missing-location');
  });

  it('builds profile prose and normalization prompts for a selected relation candidate', () => {
    const selected = candidate();
    const prosePrompt = createRelationProfileProseSystemPrompt({
      candidate: selected,
      draftMarkdown: 'Ника живет в доме у маяка.',
      entities: [storyEntity()],
      project: { title: 'Тихий город' },
    });
    const normalizationPrompt = createRelationProfileNormalizationSystemPrompt({
      candidate: selected,
      profileProse: 'Дом является местом летней жизни Ники.',
    });

    expect(prosePrompt).toContain('Это третий, творческий проход');
    expect(prosePrompt).toContain('Связь: Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место каникул');
    // The prose pass now covers BOTH the objective layer and each side's personal attitude.
    expect(prosePrompt).toContain('Опиши связь на ДВУХ уровнях');
    expect(prosePrompt).toContain('Личное отношение каждой стороны');
    expect(normalizationPrompt).toContain(`Имя tool: ${STORY_RELATIONS_NORMALIZE_TOOL_NAME}`);
    expect(normalizationPrompt).toContain('"sourceRefSlug": "CH_NIKA_1"');
    expect(normalizationPrompt).toContain('"targetRefSlug": "LOC_HOUSE_1"');
    expect(normalizationPrompt).toContain('"relationType": "место каникул"');
    expect(normalizationPrompt).toContain(
      'Не превращай relationType в имена или роли участников',
    );
    // summary is explained as the single objective field that reaches scenes; dead fields stay gone.
    expect(normalizationPrompt).toContain('ЕДИНСТВЕННОЕ объективное текстовое поле связи');
    expect(normalizationPrompt).not.toContain('"dynamics"');
    expect(normalizationPrompt).not.toContain('"tension"');
    // New extractable fields: relation visibility + per-side perspectives.
    expect(normalizationPrompt).toContain('"visibility": "assistant-visible"');
    expect(normalizationPrompt).toContain('"sourcePerspective"');
    expect(normalizationPrompt).toContain('"targetPerspective"');
    expect(normalizationPrompt).toContain('"private" — ТАЙНАЯ/скрытая связь');
  });

  it('formats only active existing relations with known endpoints', () => {
    const nika = storyEntity();
    const house = storyEntity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом',
      refSlug: 'LOC_HOUSE_1',
    });

    expect(
      formatExistingRelationsForPrompt(
        [
          relation(),
          relation({ id: 'archived', status: 'archived' }),
          relation({ id: 'missing', targetEntityId: 'missing-location' }),
        ],
        [nika, house],
      ),
    ).toBe('- Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место каникул');
  });

  it('formats existing character relations by narrative names instead of role labels', () => {
    const protagonist = storyEntity({
      attributes: { name: 'Артем' },
      id: 'character-protagonist',
      label: 'Протагонист',
      refSlug: 'CH_PROTAGONIST_1',
    });
    const sister = storyEntity({
      attributes: { name: 'Алина' },
      id: 'character-sister',
      label: 'Сестра',
      refSlug: 'CH_SESTRA_1',
    });

    expect(
      formatExistingRelationsForPrompt(
        [
          relation({
            relationType: 'брат/сестра',
            sourceEntityId: 'character-protagonist',
            targetEntityId: 'character-sister',
          }),
        ],
        [protagonist, sister],
      ),
    ).toBe(
      '- Артем (роль: Протагонист, ref: CH_PROTAGONIST_1) -> Алина (роль: Сестра, ref: CH_SESTRA_1): брат/сестра',
    );
  });
});
