import { describe, expect, it } from 'vitest';
import {
  createRelationScoutCategoryRules,
  createRelationValidationCategoryRules,
  formatCanonRelationAuditMatrix,
  formatCharacterPairAuditMatrix,
  formatEntityLocationAuditMatrix,
  formatGroupMembershipAuditMatrix,
  formatGroupToGroupAuditMatrix,
  formatLocationTopologyAuditMatrix,
} from '@features/story/story-project-hub-relation-prompt-rules';
import { getRelationToolConfig } from '@features/story/story-project-hub-relation-tools';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';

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

describe('story-project-hub-relation-prompt-rules', () => {
  it('creates scout and validation category rules for relation prompt builders', () => {
    const characterScoutRules = createRelationScoutCategoryRules(
      'social_relations',
      getRelationToolConfig('characters'),
    );
    const groupScoutRules = createRelationScoutCategoryRules(
      'social_relations',
      getRelationToolConfig('groups'),
    );
    const validationRules = createRelationValidationCategoryRules([
      'family_kinship_audit',
      'canon_relations',
    ]);

    expect(characterScoutRules.summary).toContain('только персонаж ↔ персонаж');
    expect(characterScoutRules.rules).toContain(
      '- Не возвращай связи персонаж ↔ группа: член семьи, член компании, лидер группы и похожее относится к тулу групп.',
    );
    expect(groupScoutRules.summary).toContain('персонаж ↔ группа и группа ↔ группа');
    expect(groupScoutRules.rules).toContain(
      '- Не возвращай связи персонаж ↔ персонаж: брат/сестра, дружба, супруги, личный конфликт относятся к тулу персонажей.',
    );
    expect(validationRules).toEqual(
      expect.arrayContaining([
        expect.stringContaining('родственную сетку персонажей'),
        expect.stringContaining('факты канона объясняют'),
      ]),
    );
  });

  it('formats relation audit matrices from active entities only', () => {
    const entities: readonly StoryCodexEntity[] = [
      storyEntity(),
      storyEntity({
        id: 'character-maxim',
        label: 'Максим',
        refSlug: 'CH_MAKSIM_1',
      }),
      storyEntity({
        id: 'character-archived',
        label: 'Архивный персонаж',
        refSlug: 'CH_ARCHIVED_1',
        status: 'archived',
      }),
      storyEntity({
        id: 'group-family',
        kindId: 'faction',
        label: 'Семья',
        refSlug: 'GR_FAMILY_1',
      }),
      storyEntity({
        id: 'group-locals',
        kindId: 'faction',
        label: 'Местные',
        refSlug: 'GR_LOCALS_1',
      }),
      storyEntity({
        id: 'location-house',
        kindId: 'location',
        label: 'Дом',
        refSlug: 'LOC_HOUSE_1',
      }),
      storyEntity({
        id: 'location-river',
        kindId: 'location',
        label: 'Река',
        refSlug: 'LOC_RIVER_1',
      }),
      storyEntity({
        id: 'canon-secret',
        kindId: 'rule',
        label: 'Секрет',
        refSlug: 'CANON_SECRET_1',
      }),
    ];

    expect(formatCharacterPairAuditMatrix(entities)).toContain('Ника (CH_NIKA_1)');
    expect(formatCharacterPairAuditMatrix(entities)).toContain('Максим (CH_MAKSIM_1)');
    expect(formatCharacterPairAuditMatrix(entities)).not.toContain('CH_ARCHIVED_1');
    expect(formatGroupMembershipAuditMatrix(entities)).toContain('CH_NIKA_1');
    expect(formatGroupMembershipAuditMatrix(entities)).toContain('GR_FAMILY_1');
    expect(formatGroupToGroupAuditMatrix(entities)).toContain('GR_FAMILY_1');
    expect(formatGroupToGroupAuditMatrix(entities)).toContain('GR_LOCALS_1');
    expect(formatEntityLocationAuditMatrix(entities)).toContain('CH_NIKA_1');
    expect(formatEntityLocationAuditMatrix(entities)).toContain('LOC_HOUSE_1');
    expect(formatLocationTopologyAuditMatrix(entities)).toContain('LOC_HOUSE_1');
    expect(formatLocationTopologyAuditMatrix(entities)).toContain('LOC_RIVER_1');
    expect(formatCanonRelationAuditMatrix(entities)).toContain('Канон ↔ персонажи/группы/локации');
    expect(formatCanonRelationAuditMatrix(entities)).toContain('CANON_SECRET_1');
  });

  it('returns matrix fallback text when not enough active entities are available', () => {
    expect(formatCharacterPairAuditMatrix([storyEntity()])).toBe(
      '- недостаточно активных персонажей для матрицы',
    );
    expect(formatGroupMembershipAuditMatrix([storyEntity()])).toBe(
      '- недостаточно активных персонажей или групп для матрицы',
    );
    expect(formatGroupToGroupAuditMatrix([storyEntity({ kindId: 'faction' })])).toBe(
      '- недостаточно активных групп для матрицы',
    );
    expect(formatEntityLocationAuditMatrix([storyEntity({ kindId: 'location' })])).toBe(
      '- недостаточно активных персонажей/групп или локаций для матрицы',
    );
    expect(formatLocationTopologyAuditMatrix([storyEntity({ kindId: 'location' })])).toBe(
      '- недостаточно активных локаций для матрицы',
    );
    expect(formatCanonRelationAuditMatrix([storyEntity()])).toBe(
      '- нет активных фактов канона для матрицы',
    );
  });
});
