import { describe, expect, it } from 'vitest';
import { STORY_RELATIONS_NORMALIZE_TOOL_NAME } from '@features/story/story-project-hub-relation-prompts';
import {
  parseRelationProfileNormalizationToolCall,
  type NormalizedRelationProfile,
} from '@features/story/story-project-hub-relation-profile-parser';
import type { RelationExtractionCandidate } from '@features/story/story-relation-ai-tools';

const candidate = (
  overrides: Partial<RelationExtractionCandidate> = {},
): RelationExtractionCandidate => ({
  evidence: 'Ника живет летом в доме.',
  id: 'candidate-relation-1',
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

describe('story-project-hub-relation-profile-parser', () => {
  it('parses wrapped relation profile normalization calls and pins fallback endpoints', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        function: {
          name: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
          arguments: JSON.stringify({
            relation: {
              dynamics: 'Дом задает летнюю базу Ники.',
              evidence: 'Она живет в доме у маяка.',
              relationType: 'летняя база',
              sourceEntityId: 'wrong-source',
              strength: '200',
              summary: '',
              targetEntityId: 'wrong-target',
              tension: 'Дом связан с запретом на подпол.',
            },
          }),
        },
      }),
      candidate(),
    );

    expect(normalized).toEqual({
      attributes: {
        dynamics: 'Дом задает летнюю базу Ники.',
        evidence: 'Она живет в доме у маяка.',
        profileStatus: 'candidate',
        sourceNodeId: 'candidate-relation-1',
        storyRelationProfileVersion: 1,
        tension: 'Дом связан с запретом на подпол.',
      },
      label: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): летняя база',
      relationType: 'летняя база',
      sourceEntityId: 'character-nika',
      strength: 100,
      summary: 'Дом задает летнюю базу Ники.',
      targetEntityId: 'location-house',
    } satisfies NormalizedRelationProfile);
  });

  it('falls back to candidate relation type, evidence and strength when profile is sparse', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          dynamics: '',
          strength: '-250',
          summary: '',
        },
      }),
      candidate({
        evidence: 'Текст прямо связывает Нику и дом.',
        relationType: 'место жизни',
        strength: -15,
      }),
    );

    expect(normalized).toMatchObject({
      attributes: {
        evidence: 'Текст прямо связывает Нику и дом.',
        profileStatus: 'candidate',
        sourceNodeId: 'candidate-relation-1',
        storyRelationProfileVersion: 1,
      },
      label: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место жизни',
      relationType: 'место жизни',
      sourceEntityId: 'character-nika',
      strength: -100,
      summary: 'Текст прямо связывает Нику и дом.',
      targetEntityId: 'location-house',
    });
  });
});
