import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@shared/ipc';
import {
  createRelationCandidatesFromToolCall,
  parseRelationCandidateToolCall,
  formatStoryEntitiesForRelationPrompt,
  type RelationToolConfigForAi,
  type StoryRelationAiEntity,
} from '@features/story/story-relation-ai-tools';

function entity(overrides: Partial<StoryRelationAiEntity> = {}): StoryRelationAiEntity {
  return {
    attributes: {},
    id: 'character-maxim',
    kindId: 'character',
    label: 'Максим',
    refSlug: 'CH_MAKSIM_1',
    status: 'active',
    summary: '',
    ...overrides,
  };
}

function tool(overrides: Partial<RelationToolConfigForAi> = {}): RelationToolConfigForAi {
  return {
    id: 'characters',
    ...overrides,
  };
}

describe('story relation AI tools', () => {
  it('parses sourceRefSlug and targetRefSlug and resolves them to internal ids', () => {
    const maxim = entity();
    const alina = entity({
      attributes: { name: 'Алина' } satisfies Record<string, JsonValue>,
      id: 'character-alina',
      label: 'Алина',
      refSlug: 'CH_ALINA_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Максим обижен на Алину.',
            relationType: 'брат/сестра',
            sourceRefSlug: 'CH_MAKSIM_1',
            strength: 90,
            targetRefSlug: 'CH_ALINA_1',
          },
        ],
        summary: 'ok',
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    expect(toolCall!.candidates[0]).toEqual(
      expect.not.objectContaining({
        sourceEntityId: expect.any(String),
        targetEntityId: expect.any(String),
      }),
    );
    const candidates = createRelationCandidatesFromToolCall({
      entities: [maxim, alina],
      relationTool: tool(),
      relations: [],
      toolCall: toolCall!,
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      label: 'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
      sourceEntityId: 'character-maxim',
      sourceRefSlug: 'CH_MAKSIM_1',
      targetEntityId: 'character-alina',
      targetRefSlug: 'CH_ALINA_1',
    });
  });

  it('uses narrative character names instead of role labels in relation candidate labels', () => {
    const protagonist = entity({
      attributes: { name: 'Артем' } satisfies Record<string, JsonValue>,
      id: 'character-protagonist',
      label: 'Протагонист',
      refSlug: 'CH_PROTAGONIST_1',
    });
    const sister = entity({
      attributes: { name: 'Алина' } satisfies Record<string, JsonValue>,
      id: 'character-sister',
      label: 'Сестра',
      refSlug: 'CH_SESTRA_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Артем и Алина едут в деревню как брат и сестра.',
            relationType: 'брат/сестра',
            sourceRefSlug: 'CH_PROTAGONIST_1',
            strength: 80,
            targetRefSlug: 'CH_SESTRA_1',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();

    const candidates = createRelationCandidatesFromToolCall({
      entities: [protagonist, sister],
      relationTool: tool(),
      relations: [],
      toolCall: toolCall!,
    });

    expect(candidates[0]).toMatchObject({
      label:
        'Артем (роль: Протагонист, ref: CH_PROTAGONIST_1) -> Алина (роль: Сестра, ref: CH_SESTRA_1): брат/сестра',
      sourceLabel: 'Артем (роль: Протагонист, ref: CH_PROTAGONIST_1)',
      targetLabel: 'Алина (роль: Сестра, ref: CH_SESTRA_1)',
    });
    expect(candidates[0]?.label).not.toContain('Протагонист (CH_PROTAGONIST_1)');
    expect(candidates[0]?.label).not.toContain('Сестра (CH_SESTRA_1)');
  });

  it('rejects relation types that only repeat endpoint labels or names', () => {
    const protagonist = entity({
      attributes: { name: 'Артем' } satisfies Record<string, JsonValue>,
      id: 'character-protagonist',
      label: 'Протагонист',
      refSlug: 'CH_PROTAGONIST_1',
    });
    const sister = entity({
      attributes: { name: 'Алина' } satisfies Record<string, JsonValue>,
      id: 'character-sister',
      label: 'Сестра',
      refSlug: 'CH_SESTRA_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Артем и Алина едут в деревню как брат и сестра.',
            relationType: 'Сестра и Протагонист',
            sourceRefSlug: 'CH_PROTAGONIST_1',
            strength: 80,
            targetRefSlug: 'CH_SESTRA_1',
          },
          {
            evidence: 'Артем и Алина едут в деревню как брат и сестра.',
            relationType: 'Артем и Алина',
            sourceRefSlug: 'CH_PROTAGONIST_1',
            strength: 80,
            targetRefSlug: 'CH_SESTRA_1',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    expect(
      createRelationCandidatesFromToolCall({
        entities: [protagonist, sister],
        relationTool: tool(),
        relations: [],
        toolCall: toolCall!,
      }),
    ).toEqual([]);
  });

  it('rejects ambiguous legacy labels and names', () => {
    const maxim = entity();
    const firstShadow = entity({
      attributes: { name: 'Тень' } satisfies Record<string, JsonValue>,
      id: 'character-shadow-1',
      label: 'Тень',
      refSlug: 'CH_SHADOW_1',
    });
    const secondShadow = entity({
      attributes: { name: 'Тень' } satisfies Record<string, JsonValue>,
      id: 'character-shadow-2',
      label: 'Тень',
      refSlug: 'CH_SHADOW_2',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Максим видит Тень.',
            relationType: 'преследует',
            sourceEntityId: 'Максим',
            strength: -30,
            targetEntityId: 'Тень',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    expect(
      createRelationCandidatesFromToolCall({
        entities: [maxim, firstShadow, secondShadow],
        relationTool: tool(),
        relations: [],
        toolCall: toolCall!,
      }),
    ).toEqual([]);
  });

  it('dedupes duplicate tool candidates and existing relations after resolution', () => {
    const maxim = entity();
    const alina = entity({
      id: 'character-alina',
      label: 'Алина',
      refSlug: 'CH_ALINA_1',
    });
    const den = entity({
      id: 'character-den',
      label: 'Дэн',
      refSlug: 'CH_DEN_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Максим спорит с Алиной.',
            relationType: 'конфликт',
            sourceRefSlug: 'CH_MAKSIM_1',
            strength: -50,
            targetRefSlug: 'CH_ALINA_1',
          },
          {
            evidence: 'Алина спорит с Максимом.',
            relationType: 'конфликт',
            sourceRefSlug: 'CH_ALINA_1',
            strength: -40,
            targetRefSlug: 'CH_MAKSIM_1',
          },
          {
            evidence: 'Максим дружит с Дэном.',
            relationType: 'дружба',
            sourceRefSlug: 'CH_MAKSIM_1',
            strength: 60,
            targetRefSlug: 'CH_DEN_1',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    const candidates = createRelationCandidatesFromToolCall({
      entities: [maxim, alina, den],
      relationTool: tool(),
      relations: [
        {
          relationType: 'дружба',
          sourceEntityId: 'character-den',
          status: 'active',
          targetEntityId: 'character-maxim',
        },
      ],
      toolCall: toolCall!,
    });

    expect(candidates.map((candidate) => candidate.label)).toEqual([
      'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): конфликт',
    ]);
  });

  it('does not resolve model-returned internal ids', () => {
    const maxim = entity();
    const alina = entity({
      id: 'character-alina',
      label: 'Алина',
      refSlug: 'CH_ALINA_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Максим обижен на Алину.',
            relationType: 'брат/сестра',
            sourceRefSlug: 'character-maxim',
            strength: 90,
            targetRefSlug: 'character-alina',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    expect(
      createRelationCandidatesFromToolCall({
        entities: [maxim, alina],
        relationTool: tool(),
        relations: [],
        toolCall: toolCall!,
      }),
    ).toEqual([]);
  });

  it('keeps entity-location candidates out of location topology', () => {
    const maxim = entity();
    const family = entity({
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья Максима',
      refSlug: 'GR_FAMILY_1',
    });
    const house = entity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      refSlug: 'LOC_HOUSE_1',
    });
    const village = entity({
      id: 'location-village',
      kindId: 'location',
      label: 'Деревня',
      refSlug: 'LOC_VILLAGE_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Максим живет летом в доме бабушки.',
            relationType: 'живет летом',
            sourceRefSlug: 'CH_MAKSIM_1',
            strength: 70,
            targetRefSlug: 'LOC_HOUSE_1',
          },
          {
            evidence: 'Семья использует дом как летнюю базу.',
            relationType: 'летняя база',
            sourceRefSlug: 'GR_FAMILY_1',
            strength: 65,
            targetRefSlug: 'LOC_HOUSE_1',
          },
          {
            evidence: 'Дом бабушки находится в деревне.',
            relationType: 'находится в деревне',
            sourceRefSlug: 'LOC_HOUSE_1',
            strength: 40,
            targetRefSlug: 'LOC_VILLAGE_1',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    const candidates = createRelationCandidatesFromToolCall({
      entities: [maxim, family, house, village],
      relationTool: tool({ id: 'entity-locations' }),
      relations: [],
      toolCall: toolCall!,
    });

    expect(candidates.map((candidate) => candidate.label)).toEqual([
      'Максим (CH_MAKSIM_1) -> Дом бабушки (LOC_HOUSE_1): живет летом',
      'Семья Максима (GR_FAMILY_1) -> Дом бабушки (LOC_HOUSE_1): летняя база',
    ]);
  });

  it('keeps location topology candidates out of entity-location bindings', () => {
    const maxim = entity();
    const house = entity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом бабушки',
      refSlug: 'LOC_HOUSE_1',
    });
    const village = entity({
      id: 'location-village',
      kindId: 'location',
      label: 'Деревня',
      refSlug: 'LOC_VILLAGE_1',
    });
    const toolCall = parseRelationCandidateToolCall(
      JSON.stringify({
        candidates: [
          {
            evidence: 'Дом бабушки находится в деревне.',
            relationType: 'находится в деревне',
            sourceRefSlug: 'LOC_HOUSE_1',
            strength: 40,
            targetRefSlug: 'LOC_VILLAGE_1',
          },
          {
            evidence: 'Максим живет летом в доме бабушки.',
            relationType: 'живет летом',
            sourceRefSlug: 'CH_MAKSIM_1',
            strength: 70,
            targetRefSlug: 'LOC_HOUSE_1',
          },
        ],
        tool: 'relations.validate_candidates',
      }),
    );

    expect(toolCall).not.toBeNull();
    const candidates = createRelationCandidatesFromToolCall({
      entities: [maxim, house, village],
      relationTool: tool({ id: 'location-topology' }),
      relations: [],
      toolCall: toolCall!,
    });

    expect(candidates.map((candidate) => candidate.label)).toEqual([
      'Дом бабушки (LOC_HOUSE_1) -> Деревня (LOC_VILLAGE_1): находится в деревне',
    ]);
  });

  it('formats the model directory with labels and refSlugs but without internal ids', () => {
    const directory = formatStoryEntitiesForRelationPrompt([
      entity({
        attributes: { name: 'Макс' } satisfies Record<string, JsonValue>,
        summary: 'младший брат',
      }),
    ]);

    expect(directory).toContain('Макс (роль: Максим, ref: CH_MAKSIM_1)');
    expect(directory).toContain('label=Максим');
    expect(directory).toContain('refSlug=CH_MAKSIM_1');
    expect(directory).not.toContain('id=character-maxim');
  });
});
