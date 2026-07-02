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
        // Only summary is stored; a model's stray dynamics is salvaged into it.
        sourceNodeId: 'candidate-relation-1',
        storyRelationProfileVersion: 1,
        summary: 'Дом задает летнюю базу Ники.',
      },
      label: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): летняя база',
      relationType: 'летняя база',
      secret: false,
      sourceEntityId: 'character-nika',
      sourcePerspective: null,
      summary: 'Дом задает летнюю базу Ники.',
      targetEntityId: 'location-house',
      targetPerspective: null,
    } satisfies NormalizedRelationProfile);
  });

  it('reads the secret flag and both per-side perspectives', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          relationType: 'тайный союз',
          secret: true,
          summary: 'Ника и дом связаны тайным укрытием.',
          sourcePerspective: { summary: 'Ника считает дом единственным убежищем.', band: 3 },
          targetPerspective: 'Дом — нейтральная декорация.',
        },
      }),
      candidate(),
    );

    expect(normalized).toMatchObject({
      secret: true,
      sourcePerspective: { band: 3, summary: 'Ника считает дом единственным убежищем.' },
      // A bare string perspective is accepted (lenient), band defaults to null.
      targetPerspective: { band: null, summary: 'Дом — нейтральная декорация.' },
    });
  });

  it('treats a legacy "private" visibility string as secret', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          relationType: 'тайный союз',
          summary: 'Ника и дом связаны тайным укрытием.',
          visibility: 'private',
        },
      }),
      candidate(),
    );

    expect(normalized).toMatchObject({ secret: true });
  });

  it('defaults to a non-secret relation and null perspectives for unknown/missing values', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          relationType: 'сосед',
          summary: 'Соседи по двору.',
          visibility: 'totally-bogus',
          sourcePerspective: { summary: '' },
        },
      }),
      candidate(),
    );

    expect(normalized).toMatchObject({
      secret: false,
      sourcePerspective: null,
      targetPerspective: null,
    });
  });

  it('falls back to candidate relation type and evidence when profile is sparse', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          dynamics: '',
          summary: '',
        },
      }),
      candidate({
        evidence: 'Текст прямо связывает Нику и дом.',
        relationType: 'место жизни',
      }),
    );

    expect(normalized).toMatchObject({
      attributes: {
        // Sparse profile stores no summary attribute; the card summary falls back to candidate evidence.
        sourceNodeId: 'candidate-relation-1',
        storyRelationProfileVersion: 1,
      },
      label: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место жизни',
      relationType: 'место жизни',
      sourceEntityId: 'character-nika',
      summary: 'Текст прямо связывает Нику и дом.',
      targetEntityId: 'location-house',
    });
    expect(normalized?.attributes).not.toHaveProperty('profileStatus');
  });

  it('keeps the candidate relation type when normalization repeats only endpoint labels', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          dynamics: 'Алина старается быть опорой Артему, но раздражается на его инфантильность.',
          relationType: 'Сестра и Протагонист',
          strength: 60,
          summary: 'Алина и Артем связаны как брат и сестра.',
        },
      }),
      candidate({
        evidence: 'Артем и Алина едут в деревню как брат и сестра.',
        label: 'Артем (CH_PROTAGONIST_1) -> Алина (CH_SESTRA_1): брат/сестра',
        name: 'брат/сестра',
        relationType: 'брат/сестра',
        sourceEntityId: 'character-protagonist',
        sourceLabel: 'Артем (CH_PROTAGONIST_1)',
        sourceRefSlug: 'CH_PROTAGONIST_1',
        targetEntityId: 'character-sister',
        targetLabel: 'Алина (CH_SESTRA_1)',
        targetRefSlug: 'CH_SESTRA_1',
      }),
    );

    expect(normalized).toMatchObject({
      label: 'Артем (CH_PROTAGONIST_1) -> Алина (CH_SESTRA_1): брат/сестра',
      relationType: 'брат/сестра',
      sourceEntityId: 'character-protagonist',
      targetEntityId: 'character-sister',
    });
  });
});
