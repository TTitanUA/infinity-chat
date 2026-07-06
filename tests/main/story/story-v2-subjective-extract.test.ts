// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import { runStoryV2SubjectiveProposalExtractor } from '@main/story/story-v2-subjective-extract';
import { updateStoryV2SubjectiveProposalMetadata } from '@main/story/story-runtime-narrator-subjective-v2';
import {
  isStoryThemeEntityKindId,
  selectStorySubjectiveEligibleRefs,
  type StoryRuntimeEntityRef,
} from '@main/story/story-runtime-context';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';

const ENTITY_REFS: StoryRuntimeEntityRef[] = [
  { id: 'anna', kindId: 'character', label: 'Анна', refSlug: 'anna', name: 'Анна' } as never,
  { id: 'max', kindId: 'character', label: 'Макс', refSlug: 'max', name: 'Макс' } as never,
];

const INPUT_SPLIT: StoryAgenticInputSplit = {
  rawInput: 'спрашиваю Анну про записку',
  playerAction: 'спрашиваю Анну про записку',
  playerSelfReport: '',
  oocDirective: '',
  privateAsides: [],
};

const ENTITY_LABELS = new Map([
  ['anna', 'Анна'],
  ['max', 'Макс'],
]);

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? 'junk',
      finishReason: 'stop',
    }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

describe('runStoryV2SubjectiveProposalExtractor', () => {
  it('extracts proposals for known holders and drops unknown entity ids', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        proposals: [
          {
            holderEntityId: 'anna',
            targetEntityId: 'max',
            kind: 'sentiment',
            stateKey: 'trust',
            proposedValue: {
              summary: 'Анна стала меньше доверять Максу после расспросов.',
              evidence: ['Анна отвела взгляд и сменила тему.'],
              confidence: 0.8,
              polarity: -1,
              band: null,
              details: {},
            },
            rationale: 'Видно из прозы.',
          },
          {
            holderEntityId: 'ghost',
            kind: 'sentiment',
            stateKey: 'fear',
            proposedValue: { summary: 'неизвестный', evidence: [], confidence: 0.9 },
            rationale: '',
          },
        ],
      }),
    );

    const drafts = await runStoryV2SubjectiveProposalExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      holderEntityIds: ['anna'],
      inputSplit: INPUT_SPLIT,
      npcPrivateProposals: [],
      currentSubjectiveRows: [],
      finalProse: 'Анна отвела взгляд, когда Макс спросил про записку.',
      entityLabels: ENTITY_LABELS,
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ holderEntityId: 'anna', targetEntityId: 'max', kind: 'sentiment' });
  });

  it('reports the raw response and per-stage parse stats through captureTrace', async () => {
    const rawResponse = JSON.stringify({
      proposals: [
        {
          holderEntityId: 'anna',
          targetEntityId: 'max',
          kind: 'sentiment',
          stateKey: 'trust',
          proposedValue: {
            summary: 'Анна насторожилась.',
            evidence: ['Отвела взгляд.'],
            confidence: 0.7,
            polarity: -0.5,
            band: null,
            details: {},
          },
          rationale: 'из прозы',
        },
        // self-directed sentiment → dropped by the identity gate, must show up in droppedIdentity
        {
          holderEntityId: 'anna',
          targetEntityId: null,
          kind: 'sentiment',
          stateKey: 'self',
          proposedValue: { summary: 'уязвимость', evidence: [], confidence: 0.6 },
          rationale: '',
        },
      ],
    });
    const adapter = adapterReturning(rawResponse);
    const captured: unknown[] = [];

    await runStoryV2SubjectiveProposalExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      holderEntityIds: ['anna'],
      inputSplit: INPUT_SPLIT,
      npcPrivateProposals: [],
      currentSubjectiveRows: [],
      finalProse: 'Анна насторожилась.',
      entityLabels: ENTITY_LABELS,
      captureTrace: (trace) => {
        captured.push(trace);
      },
    });

    expect(captured).toHaveLength(1);
    const trace = captured[0] as {
      rawResponse: string;
      parseStats: { rawCandidates: number; kept: number; droppedIdentity: number };
    };
    expect(trace.rawResponse).toBe(rawResponse);
    expect(trace.parseStats).toMatchObject({ rawCandidates: 2, kept: 1, droppedIdentity: 1 });
  });

  it('builds a frame-free Russian prompt with roster ids, holders, hints and the prose', async () => {
    const adapter = adapterReturning(JSON.stringify({ proposals: [] }));

    await runStoryV2SubjectiveProposalExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      holderEntityIds: ['anna'],
      inputSplit: INPUT_SPLIT,
      npcPrivateProposals: [
        {
          entityId: 'anna',
          psycheSignals: [
            { kind: 'currentThought', stateKey: 'default', summary: 'он что-то подозревает' },
          ],
          perceptionDeltas: [],
        },
      ],
      currentSubjectiveRows: [],
      finalProse: 'Анна напряглась.',
      entityLabels: ENTITY_LABELS,
    });

    const call = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
      messages: { role: string; content: string }[];
    };
    const prompt = call.messages.map((message) => message.content).join('\n');

    expect(prompt).toContain('anna: Анна');
    expect(prompt).toContain('id этих персонажей: anna');
    expect(prompt).toContain('Анна напряглась.');
    expect(prompt).toContain('он что-то подозревает');
  });

  it('lists attribute meaning for aboutAttribute and forbids tagging impressions/behavior', async () => {
    const adapter = adapterReturning(JSON.stringify({ proposals: [] }));

    await runStoryV2SubjectiveProposalExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      holderEntityIds: ['anna'],
      inputSplit: INPUT_SPLIT,
      npcPrivateProposals: [],
      currentSubjectiveRows: [],
      finalProse: 'Анна напряглась.',
      entityLabels: ENTITY_LABELS,
      knownAttributeKeys: ['appearance'],
      knownAttributeDescriptors: [
        {
          key: 'appearance',
          label: 'Внешность',
          meaning: 'Видимые постоянные признаки тела и лица без возраста.',
        },
      ],
    });

    const system =
      (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
        messages: { role: string; content: string }[];
      };
    const systemPrompt = system.messages.find((message) => message.role === 'system')?.content ?? '';

    // The directory carries the author-written meaning, so the model picks by sense, not by name.
    expect(systemPrompt).toContain(
      'appearance (Внешность): Видимые постоянные признаки тела и лица без возраста.',
    );
    // Tightened guidance: impressions/behavior/evaluations must stay aboutAttribute: null.
    expect(systemPrompt).toContain('aboutAttribute: null');
    expect(systemPrompt).toContain('по СМЫСЛУ');
    // With descriptors supplied, the legacy bare-key listing is gone.
    expect(systemPrompt).not.toContain('Допустимые ключи aboutAttribute');
  });

  it('falls back to a bare key list when only keys (no descriptors) are supplied', async () => {
    const adapter = adapterReturning(JSON.stringify({ proposals: [] }));

    await runStoryV2SubjectiveProposalExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      holderEntityIds: ['anna'],
      inputSplit: INPUT_SPLIT,
      npcPrivateProposals: [],
      currentSubjectiveRows: [],
      finalProse: 'Анна напряглась.',
      entityLabels: ENTITY_LABELS,
      knownAttributeKeys: ['appearance', 'age'],
    });

    const system =
      (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
        messages: { role: string; content: string }[];
      };
    const systemPrompt = system.messages.find((message) => message.role === 'system')?.content ?? '';

    expect(systemPrompt).toContain('Допустимые ключи aboutAttribute: appearance, age.');
    expect(systemPrompt).not.toContain('Справочник характеристик');
  });
});

describe('selectStorySubjectiveEligibleRefs (theme-entity leak guard)', () => {
  it('flags rule/quest/species/magic-system kinds as theme entities, keeps actors/objects', () => {
    expect(isStoryThemeEntityKindId('rule')).toBe(true);
    expect(isStoryThemeEntityKindId('quest')).toBe(true);
    expect(isStoryThemeEntityKindId('species')).toBe(true);
    expect(isStoryThemeEntityKindId('magic-system')).toBe(true);
    expect(isStoryThemeEntityKindId('character')).toBe(false);
    expect(isStoryThemeEntityKindId('faction')).toBe(false);
    expect(isStoryThemeEntityKindId('location')).toBe(false);
    expect(isStoryThemeEntityKindId('item')).toBe(false);
  });

  it('drops rule/quest/species/magic-system refs but keeps character/faction/location', () => {
    const refs = [
      ...ENTITY_REFS,
      { id: 'faction-1', kindId: 'faction', label: 'Взрослые', refSlug: 'F1' } as never,
      { id: 'loc-1', kindId: 'location', label: 'База', refSlug: 'L1' } as never,
      { id: 'rule-1', kindId: 'rule', label: 'Артём проходит трансформацию', refSlug: 'CN_1' } as never,
      { id: 'quest-1', kindId: 'quest', label: 'Финал зависит от воли', refSlug: 'QU_1' } as never,
      { id: 'species-1', kindId: 'species', label: 'Эльфы', refSlug: 'SP_1' } as never,
      { id: 'magic-1', kindId: 'magic-system', label: 'Плетение', refSlug: 'MG_1' } as never,
    ];

    const eligible = selectStorySubjectiveEligibleRefs(refs).map((ref) => ref.id);

    expect(eligible).toEqual(['anna', 'max', 'faction-1', 'loc-1']);
  });
});

describe('updateStoryV2SubjectiveProposalMetadata', () => {
  const assistantMessage = {
    id: 'assistant-1',
    content: 'Анна отвела взгляд.',
    metadata_json: {},
  } as never;

  function baseInput(repositories: unknown, holderEntityIds: readonly string[]) {
    return {
      repositories: repositories as never,
      adapter: adapterReturning(JSON.stringify({ proposals: [] })),
      providerId: 'p',
      model: 'm',
      settings: {},
      project: { id: 'project-1' } as never,
      session: { id: 'session-1' } as never,
      userMessage: { id: 'user-1' } as never,
      assistantMessage,
      turnRunId: 'run-1',
      storyEntityRefs: ENTITY_REFS,
      holderEntityIds,
      presentEntityIds: ['anna', 'max'],
      npcPrivateProposals: [],
      inputSplit: INPUT_SPLIT,
      entityLabels: ENTITY_LABELS,
    };
  }

  it('marks the metadata skipped when there are no holders', async () => {
    const updateMessage = vi.fn(async (args: { metadata: unknown }) => ({
      id: 'assistant-1',
      metadata_json: args.metadata,
    }));
    const repositories = { messages: { updateMessage }, storySubjective: {} };

    await updateStoryV2SubjectiveProposalMetadata(baseInput(repositories, []));

    const metadata = updateMessage.mock.calls[0]?.[0].metadata as {
      story: { subjectiveProposals: { status: string } };
    };
    expect(metadata.story.subjectiveProposals.status).toBe('skipped');
  });

  it("turns an NPC agent's psyche self-report into an 'agent'-source proposal", async () => {
    const createProposalsForAssistantMessage = vi.fn(
      async (args: {
        proposals: { source: string }[];
        buildAssistantMetadata: (rows: unknown[]) => unknown;
      }) => ({
        assistantMessage: { id: 'assistant-1', metadata_json: args.buildAssistantMetadata([]) },
        proposals: [],
      }),
    );
    const repositories = {
      messages: { updateMessage: vi.fn() },
      storyProfileFields: { listFields: vi.fn(async () => []) },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
        listPendingProposals: vi.fn(async () => []),
        createProposalsForAssistantMessage,
      },
    };
    const input = baseInput(repositories, ['anna']);
    // extractor returns nothing; the agent's own psyche signal must still reach the queue.
    input.adapter = adapterReturning(JSON.stringify({ proposals: [] }));
    input.npcPrivateProposals = [
      {
        entityId: 'anna',
        perceptionDeltas: [],
        psycheSignals: [
          {
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'Колеблется, открыться ли Максу.',
            targetEntityId: null,
            evidence: ['Подбирает слова.'],
            confidence: 0.8,
          },
        ],
      },
    ] as never;

    const result = await updateStoryV2SubjectiveProposalMetadata(input);

    const created = createProposalsForAssistantMessage.mock.calls[0]?.[0] as {
      proposals: { source: string; kind: string; holderEntityId: string }[];
    };
    expect(created.proposals).toHaveLength(1);
    expect(created.proposals[0]).toMatchObject({
      source: 'agent',
      kind: 'currentThought',
      holderEntityId: 'anna',
    });

    const story = (result as { metadata_json: { story: { v2: unknown } } }).metadata_json.story;
    const subjectiveExtract = (story.v2 as { subjectiveExtract: unknown }).subjectiveExtract as {
      pipeline: { agentDrafts: number };
    };
    expect(subjectiveExtract.pipeline.agentDrafts).toBe(1);
  });

  it('creates review-gated proposals and writes the debug metadata shape', async () => {
    const proposalRow = {
      id: 'prop-1',
      holder_entity_id: 'anna',
      target_entity_id: 'max',
      kind: 'sentiment',
      state_key: 'trust',
      proposed_value_json: { summary: 'меньше доверяет', confidence: 0.8 },
      confidence: 0.8,
      source: 'extractor',
      status: 'pending',
      rationale: 'из прозы',
    };
    const createProposalsForAssistantMessage = vi.fn(
      async (args: { buildAssistantMetadata: (rows: unknown[]) => unknown }) => ({
        assistantMessage: {
          id: 'assistant-1',
          metadata_json: args.buildAssistantMetadata([proposalRow]),
        },
        proposals: [proposalRow],
      }),
    );
    const repositories = {
      messages: { updateMessage: vi.fn() },
      storyProfileFields: { listFields: vi.fn(async () => []) },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
        listPendingProposals: vi.fn(async () => []),
        createProposalsForAssistantMessage,
      },
    };
    const input = baseInput(repositories, ['anna']);
    input.adapter = adapterReturning(
      JSON.stringify({
        proposals: [
          {
            holderEntityId: 'anna',
            targetEntityId: 'max',
            kind: 'sentiment',
            stateKey: 'trust',
            proposedValue: {
              summary: 'Анна стала меньше доверять Максу после расспросов.',
              evidence: ['Анна отвела взгляд.'],
              confidence: 0.8,
              polarity: -1,
              band: null,
              details: {},
            },
            rationale: 'Видно из прозы.',
          },
        ],
      }),
    );

    const result = await updateStoryV2SubjectiveProposalMetadata(input);

    expect(createProposalsForAssistantMessage).toHaveBeenCalledTimes(1);
    const created = createProposalsForAssistantMessage.mock.calls[0]?.[0] as {
      proposals: { holderEntityId: string; source: string }[];
    };
    expect(created.proposals[0]).toMatchObject({ holderEntityId: 'anna', source: 'extractor' });

    const story = (
      result as { metadata_json: { story: { subjectiveProposals: unknown; v2: unknown } } }
    ).metadata_json.story;
    const metadata = story.subjectiveProposals as { status: string; items: unknown[] };
    expect(metadata.status).toBe('ok');
    expect(metadata.items).toHaveLength(1);
    expect(metadata.items[0]).toMatchObject({
      id: 'prop-1',
      holderEntityId: 'anna',
      kind: 'sentiment',
      summary: 'меньше доверяет',
      status: 'pending',
    });

    // Observability blob lives under v2 (guard-free), carrying the raw response + stage counts.
    const subjectiveExtract = (story.v2 as { subjectiveExtract: unknown }).subjectiveExtract as {
      status: string;
      pipeline: { rawCandidates: number; parsed: number; kept: number };
      traces: { holderEntityId: string; rawResponse: string }[];
    };
    expect(subjectiveExtract.status).toBe('ok');
    expect(subjectiveExtract.pipeline).toMatchObject({ rawCandidates: 1, parsed: 1, kept: 1 });
    expect(subjectiveExtract.traces).toHaveLength(1);
    expect(subjectiveExtract.traces[0]).toMatchObject({ holderEntityId: 'anna' });
    expect(subjectiveExtract.traces[0]?.rawResponse).toContain('меньше доверять');
  });

  it('drops a proposal whose target is a rule/quest theme entity (leak guard)', async () => {
    const createProposalsForAssistantMessage = vi.fn(
      async (args: {
        proposals: { holderEntityId: string; targetEntityId: string | null }[];
        buildAssistantMetadata: (rows: unknown[]) => unknown;
      }) => ({
        assistantMessage: { id: 'assistant-1', metadata_json: args.buildAssistantMetadata([]) },
        proposals: [],
      }),
    );
    const repositories = {
      messages: { updateMessage: vi.fn() },
      storyProfileFields: { listFields: vi.fn(async () => []) },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
        listPendingProposals: vi.fn(async () => []),
        createProposalsForAssistantMessage,
      },
    };
    const input = baseInput(repositories, ['anna']);
    // Roster includes a rule theme entity; the model points a belief at it — must be dropped.
    input.storyEntityRefs = [
      ...ENTITY_REFS,
      { id: 'rule-1', kindId: 'rule', label: 'Артём проходит трансформацию', refSlug: 'CN_1' } as never,
    ];
    input.adapter = adapterReturning(
      JSON.stringify({
        proposals: [
          {
            holderEntityId: 'anna',
            targetEntityId: 'rule-1',
            kind: 'belief',
            stateKey: 'theme',
            proposedValue: {
              summary: 'Анна думает про правило-тему.',
              evidence: ['x'],
              confidence: 0.8,
              polarity: 0,
              band: null,
              details: {},
            },
            rationale: 'leak',
          },
        ],
      }),
    );

    await updateStoryV2SubjectiveProposalMetadata(input);

    const created = createProposalsForAssistantMessage.mock.calls[0]?.[0];
    // The rule-targeted belief never reaches the review queue.
    expect((created?.proposals ?? []).some((p) => p.targetEntityId === 'rule-1')).toBe(false);
    // The rule entity is not even offered to the model in the roster.
    const prompt = (input.adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');
    expect(prompt).not.toContain('rule-1');
  });

  it('extracts the player (Я:) self-report into a manual-source proposal, even with no NPC holders (B5)', async () => {
    const createProposalsForAssistantMessage = vi.fn(
      async (args: {
        proposals: {
          holderEntityId: string;
          kind: string;
          source: string;
          proposedValue: { summary: string };
        }[];
        buildAssistantMetadata: (rows: unknown[]) => unknown;
      }) => ({
        assistantMessage: {
          id: 'assistant-1',
          metadata_json: args.buildAssistantMetadata(
            args.proposals.map((proposal, index) => ({
              id: `prop-${index}`,
              holder_entity_id: proposal.holderEntityId,
              target_entity_id: null,
              kind: proposal.kind,
              state_key: 'default',
              proposed_value_json: proposal.proposedValue,
              confidence: 0.9,
              source: proposal.source,
              status: 'pending',
              rationale: '',
            })),
          ),
        },
        proposals: [],
      }),
    );
    const repositories = {
      messages: { updateMessage: vi.fn() },
      storyProfileFields: { listFields: vi.fn(async () => []) },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
        listPendingProposals: vi.fn(async () => []),
        createProposalsForAssistantMessage,
      },
    };
    const input = {
      ...baseInput(repositories, []),
      // The human player (anna) is the (Я:) holder; no AI NPCs in this scene.
      playerSelfReportHolderEntityId: 'anna',
      inputSplit: { ...INPUT_SPLIT, playerSelfReport: 'я боюсь, что Макс меня раскусит' },
      adapter: adapterReturning(
        JSON.stringify({
          proposals: [
            {
              holderEntityId: 'anna',
              targetEntityId: null,
              kind: 'currentThought',
              stateKey: 'default',
              proposedValue: {
                summary: 'Боится, что Макс её раскусит.',
                evidence: ['игрок написал: я боюсь'],
                confidence: 0.9,
                polarity: 0,
                band: null,
                details: {},
              },
              rationale: 'слова игрока',
            },
          ],
        }),
      ),
    };

    const result = await updateStoryV2SubjectiveProposalMetadata(input);

    // Only the player self-report extract runs (no NPC holders).
    expect((input.adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);

    const created = createProposalsForAssistantMessage.mock.calls[0]?.[0] as {
      proposals: { source: string; holderEntityId: string; kind: string }[];
    };
    expect(created.proposals).toHaveLength(1);
    expect(created.proposals[0]).toMatchObject({
      source: 'manual',
      holderEntityId: 'anna',
      kind: 'currentThought',
    });

    const subjectiveExtract = (
      result as { metadata_json: { story: { v2: { subjectiveExtract: unknown } } } }
    ).metadata_json.story.v2.subjectiveExtract as {
      status: string;
      pipeline: { playerDrafts: number };
    };
    expect(subjectiveExtract.status).toBe('ok');
    expect(subjectiveExtract.pipeline.playerDrafts).toBe(1);
  });

  it('runs one reflection per holder (9b ×N) and keeps each holder to its own psyche', async () => {
    const createProposalsForAssistantMessage = vi.fn(
      async (args: {
        proposals: {
          holderEntityId: string;
          source: string;
          proposedValue: { summary: string };
        }[];
        buildAssistantMetadata: (rows: unknown[]) => unknown;
      }) => ({
        assistantMessage: {
          id: 'assistant-1',
          metadata_json: args.buildAssistantMetadata(
            args.proposals.map((proposal, index) => ({
              id: `prop-${index}`,
              holder_entity_id: proposal.holderEntityId,
              target_entity_id: null,
              kind: 'sentiment',
              state_key: 'k',
              proposed_value_json: proposal.proposedValue,
              confidence: 0.8,
              source: proposal.source,
              status: 'pending',
              rationale: '',
            })),
          ),
        },
        proposals: [],
      }),
    );
    const repositories = {
      messages: { updateMessage: vi.fn() },
      storyProfileFields: { listFields: vi.fn(async () => []) },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
        listPendingProposals: vi.fn(async () => []),
        createProposalsForAssistantMessage,
      },
    };
    const input = baseInput(repositories, ['anna', 'max']);
    // Anna's reflection also hallucinates a draft about Max — per-NPC isolation must drop it.
    input.adapter = adapterReturning(
      JSON.stringify({
        proposals: [
          {
            holderEntityId: 'anna',
            targetEntityId: 'max',
            kind: 'sentiment',
            stateKey: 'trust',
            proposedValue: {
              summary: 'Анна меньше доверяет Максу.',
              evidence: ['Отвела взгляд.'],
              confidence: 0.8,
              polarity: -1,
              band: null,
              details: {},
            },
            rationale: 'из прозы',
          },
          {
            holderEntityId: 'max',
            targetEntityId: 'anna',
            kind: 'sentiment',
            stateKey: 'leak',
            proposedValue: {
              summary: 'ЛИШНЕЕ-про-Макса-из-прогона-Анны',
              evidence: ['x'],
              confidence: 0.8,
              polarity: 0,
              band: null,
              details: {},
            },
            rationale: '',
          },
        ],
      }),
      JSON.stringify({
        proposals: [
          {
            holderEntityId: 'max',
            targetEntityId: 'anna',
            kind: 'sentiment',
            stateKey: 'curiosity',
            proposedValue: {
              summary: 'Макс заинтригован Анной.',
              evidence: ['Подался вперёд.'],
              confidence: 0.8,
              polarity: 0.5,
              band: null,
              details: {},
            },
            rationale: 'из прозы',
          },
        ],
      }),
    );

    const result = await updateStoryV2SubjectiveProposalMetadata(input);

    // One extractor call per holder.
    expect((input.adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);

    const created = createProposalsForAssistantMessage.mock.calls[0]?.[0] as {
      proposals: { holderEntityId: string; proposedValue: { summary: string } }[];
    };
    expect(created.proposals.map((proposal) => proposal.holderEntityId).sort()).toEqual([
      'anna',
      'max',
    ]);
    // The cross-holder hallucination from Anna's run never reaches the queue.
    expect(
      created.proposals.some((proposal) => proposal.proposedValue.summary.includes('ЛИШНЕЕ')),
    ).toBe(false);

    const subjectiveExtract = (
      result as { metadata_json: { story: { v2: { subjectiveExtract: unknown } } } }
    ).metadata_json.story.v2.subjectiveExtract as {
      pipeline: { extractorDrafts: number };
      traces: { holderEntityId: string }[];
    };
    expect(subjectiveExtract.traces.map((trace) => trace.holderEntityId).sort()).toEqual([
      'anna',
      'max',
    ]);
    expect(subjectiveExtract.pipeline.extractorDrafts).toBe(2);
  });
});
