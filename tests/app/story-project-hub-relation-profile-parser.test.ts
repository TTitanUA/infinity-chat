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
        // Only summary is stored; a model's stray dynamics is salvaged into it.
        profileStatus: 'candidate',
        sourceNodeId: 'candidate-relation-1',
        storyRelationProfileVersion: 1,
        summary: 'Дом задает летнюю базу Ники.',
      },
      label: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): летняя база',
      relationType: 'летняя база',
      sourceEntityId: 'character-nika',
      sourcePerspective: null,
      strength: 100,
      summary: 'Дом задает летнюю базу Ники.',
      targetEntityId: 'location-house',
      targetPerspective: null,
      visibility: 'assistant-visible',
    } satisfies NormalizedRelationProfile);
  });

  it('reads relation visibility and both per-side perspectives', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          relationType: 'тайный союз',
          strength: 70,
          summary: 'Ника и дом связаны тайным укрытием.',
          visibility: 'private',
          sourcePerspective: { summary: 'Ника считает дом единственным убежищем.', band: 3 },
          targetPerspective: 'Дом — нейтральная декорация.',
        },
      }),
      candidate(),
    );

    expect(normalized).toMatchObject({
      visibility: 'private',
      sourcePerspective: { band: 3, summary: 'Ника считает дом единственным убежищем.' },
      // A bare string perspective is accepted (lenient), band defaults to null.
      targetPerspective: { band: null, summary: 'Дом — нейтральная декорация.' },
    });
  });

  it('defaults to assistant-visible and null perspectives for unknown/missing values', () => {
    const normalized = parseRelationProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_RELATIONS_NORMALIZE_TOOL_NAME,
        relation: {
          relationType: 'сосед',
          strength: 10,
          summary: 'Соседи по двору.',
          visibility: 'totally-bogus',
          sourcePerspective: { summary: '' },
        },
      }),
      candidate(),
    );

    expect(normalized).toMatchObject({
      visibility: 'assistant-visible',
      sourcePerspective: null,
      targetPerspective: null,
    });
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
        // Sparse profile stores no summary attribute; the card summary falls back to candidate evidence.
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
