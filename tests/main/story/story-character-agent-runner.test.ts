// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runStoryCharacterAgents } from '@main/story/story-character-agent-runner';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryCharacterAgentRow,
  StoryCharacterAgentRunRow,
  StorySubjectiveStateRow,
} from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryMechanicsState } from '@shared/story-state';
import type { StoryScenePreparation } from '@shared/story-settings';
import type { StorySubjectiveKind, StorySubjectiveValue } from '@shared/story-subjective';

const project = {
  id: 'project-1',
} as ProjectRow;
const session = {
  id: 'session-1',
} as SessionRow;
const userMessage = {
  id: 'message-user-1',
  role: 'user',
  content: 'Hero taps the locked bag.',
} as MessageRow;
const recentMessages = [
  {
    id: 'message-old-1',
    role: 'assistant',
    content: 'Max keeps the bag close.',
  } as MessageRow,
];
const sceneSetup: StoryScenePreparation = {
  confirmed: true,
  confirmedAt: '2026-06-05T10:00:00.000Z',
  location: 'Old clubhouse',
  participants: ['actor-player', 'actor-max'],
  actors: [],
  npcAgents: [{ entityId: 'actor-max', enabled: true, agentMode: 'manual' }],
  openingSituation: 'A locked bag sits between Hero and Max.',
  possibleDevelopments: [],
  playerRoleMode: 'character',
  playerRoleEntityId: 'actor-player',
  playerRoleLabel: 'Hero',
  playerRoleInstructions: '',
  softLengthTarget: { unit: 'turns', value: 3, note: '' },
  references: {
    fileIds: [],
    memoryItemIds: [],
    storyEntityIds: [],
    storyEventIds: [],
  },
};
const state: StoryMechanicsState = {
  version: 1,
  stats: [],
  flags: {},
  scene: {
    location: 'Old clubhouse',
    participants: ['actor-player', 'actor-max'],
    timeBlock: null,
    toneTags: ['tense'],
    objective: 'Discover what is in the bag.',
  },
};
const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
];
const actorSceneSetup: StoryScenePreparation = {
  ...sceneSetup,
  participants: ['actor-player', 'actor-ari', 'actor-bea'],
  actors: [
    {
      entityId: 'actor-ari',
      controller: 'ai-personal',
      roleLabel: 'Ari',
      instructions: '',
    },
    {
      entityId: 'actor-player',
      controller: 'player',
      roleLabel: 'Hero',
      instructions: '',
    },
    {
      entityId: 'actor-bea',
      controller: 'ai-personal',
      roleLabel: 'Bea',
      instructions: '',
    },
  ],
  npcAgents: [],
};
const actorStoryEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-ari', kindId: 'character', label: 'Ari', refSlug: 'CH_ARI_1' },
  { id: 'actor-bea', kindId: 'character', label: 'Bea', refSlug: 'CH_BEA_1' },
  { id: 'actor-dina', kindId: 'character', label: 'Dina', refSlug: 'CH_DINA_1' },
];
const agent = {
  id: 'agent-1',
  project_id: 'project-1',
  entity_id: 'actor-max',
  enabled: true,
  display_name: 'Max',
  public_persona: 'Looks relaxed under pressure.',
  private_notes: 'The bag contains the spare key.',
  goals_json: ['keep the spare key hidden'],
  boundaries_json: ['do not reveal private notes'],
  settings_json: {},
  created_at: '2026-06-05T10:00:00.000Z',
  updated_at: '2026-06-05T10:00:00.000Z',
} as StoryCharacterAgentRow;
const ariAgent = makeAgent({
  id: 'agent-ari',
  entityId: 'actor-ari',
  displayName: 'Ari',
  privateNotes: 'Ari private salt phrase.',
});
const beaAgent = makeAgent({
  id: 'agent-bea',
  entityId: 'actor-bea',
  displayName: 'Bea',
  privateNotes: 'Bea private sugar phrase.',
});

describe('runStoryCharacterAgents', () => {
  it('uses non-streaming completions for hidden personal NPC agent passes', async () => {
    const createRun = vi.fn(async (input) => {
      return {
        id: 'run-1',
        turn_run_id: input.turnRunId,
        project_id: input.projectId,
        session_id: input.sessionId,
        agent_id: input.agentId,
        entity_id: input.entityId,
        user_message_id: input.userMessageId,
        narrator_assistant_message_id: input.narratorAssistantMessageId,
        status: input.status,
        sanitized_intent_json: input.sanitizedIntent,
        trace_json: input.trace,
        error_json: input.error,
        created_at: '2026-06-05T10:01:00.000Z',
      } as StoryCharacterAgentRunRow;
    });
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const completeChat = vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content: JSON.stringify({
          intent: 'Max keeps his relaxed mask and blocks attention from the bag.',
          publicIntent: 'Max tries to look calm and prepared.',
          speech: 'Just being prepared.',
          action: 'keeps one hand on the bag',
          visibleEmotion: 'controlled calm',
          publicConstraints: ['do not reveal the secret'],
        }),
        finishReason: 'stop',
      };
    });
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]).toMatchObject({
      entityId: 'actor-max',
      displayName: 'Max',
      status: 'ok',
      publicIntent: 'Max tries to look calm and prepared.',
      speech: 'Just being prepared.',
    });
    expect(result.intents[0]?.intent).not.toContain('spare key');
    expect(result.debugRuns[0]).toMatchObject({ runId: 'run-1', refSlug: 'CH_MAX_1' });
    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'ok',
        trace: { redacted: true, responseLength: expect.any(Number), subjectiveContextItems: 0 },
      }),
    );
    const systemPrompt = getSystemPrompt(capturedMessages[0]);
    expect(systemPrompt).toContain('story character agent intent request');
    expect(systemPrompt).toContain('CH_MAX_1');
    expect(systemPrompt).toContain('Subjective context for this character:\nnone');
  });

  it('parses and stores structured psyche self-report signals', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async (input) => {
        capturedMessages.push([...input.messages]);

        return {
          content: JSON.stringify({
            intent: 'Max keeps the relaxed mask while reassessing Hero.',
            publicIntent: 'Max tries to stay calm.',
            speech: 'Fine. You remembered.',
            visibleEmotion: 'controlled relief',
            psycheSignals: [
              {
                targetEntityId: 'actor-player',
                kind: 'sentiment',
                stateKey: 'warmth',
                summary: 'Max warms toward Hero after the returned key.',
                evidence: ['Hero returned the key.'],
                confidence: 0.78,
                polarity: 0.5,
                band: 1,
                rationale: 'This is Max reporting his own reaction.',
              },
              {
                targetEntityId: 'actor-player',
                kind: 'desiredImage',
                stateKey: 'mask',
                summary: 'Max wants Hero to see him as calm, not relieved.',
                evidence: ['Max keeps his relaxed mask.'],
                confidence: 0.7,
                polarity: 0,
                band: null,
                rationale: 'Image management is intentional.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents[0]?.psycheSignals).toEqual([
      expect.objectContaining({ kind: 'sentiment', targetEntityId: 'actor-player' }),
      expect.objectContaining({ kind: 'desiredImage', stateKey: 'mask' }),
    ]);
    expect(result.debugRuns[0]?.psycheSignals).toEqual(result.intents[0]?.psycheSignals);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        sanitizedIntent: expect.objectContaining({
          psycheSignals: expect.arrayContaining([
            expect.objectContaining({
              summary: 'Max warms toward Hero after the returned key.',
              rationale: 'This is Max reporting his own reaction.',
            }),
          ]),
        }),
      }),
    );
    expect(getSystemPrompt(capturedMessages[0])).toContain('psycheSignals');
  });

  it('parses typed image intent entity ids and prompts ambiguity rules', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async (input) => {
        capturedMessages.push([...input.messages]);

        return {
          content: JSON.stringify({
            intent: 'Max tries to seem unaffected.',
            publicIntent: 'Max keeps his voice clipped.',
            imageIntent: {
              audience: 'Hero',
              targetEntityId: 'actor-player',
              about: 'self',
              aboutEntityId: null,
              desiredShift: 'Hero should read Max as indifferent.',
              method: 'short answer',
            },
          }),
          finishReason: 'stop',
        };
      }),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents[0]?.imageIntent).toEqual({
      audience: 'Hero',
      targetEntityId: 'actor-player',
      about: 'self',
      aboutEntityId: null,
      desiredShift: 'Hero should read Max as indifferent.',
      method: 'short answer',
    });
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        sanitizedIntent: expect.objectContaining({
          imageIntent: expect.objectContaining({
            targetEntityId: 'actor-player',
            aboutEntityId: null,
          }),
        }),
      }),
    );

    const systemPrompt = getSystemPrompt(capturedMessages[0]);
    const userPrompt = getUserPrompt(capturedMessages[0]);

    expect(systemPrompt).toContain(
      'imageIntent.targetEntityId must be a known present scene entity id or null.',
    );
    expect(systemPrompt).toContain(
      'imageIntent.aboutEntityId is null for self or a known present scene entity id.',
    );
    expect(systemPrompt).toContain(
      'If imageIntent target/audience is ambiguous, leave imageIntent null rather than guessing.',
    );
    expect(userPrompt).toContain('"targetEntityId":null');
    expect(userPrompt).toContain('"aboutEntityId":null');
  });

  it('redacts private fragments from structured psyche signals', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: JSON.stringify({
          intent: 'Max hides the bag.',
          publicIntent: 'Max keeps things quiet.',
          psycheSignals: [
            {
              targetEntityId: 'actor-player',
              kind: 'belief',
              stateKey: 'hero-saw-secret',
              summary: 'Max worries Hero noticed The bag contains the spare key.',
              evidence: ['Hero looked at The bag contains the spare key.'],
              confidence: 0.8,
              polarity: -0.4,
              band: -1,
              rationale: 'The bag contains the spare key. should remain hidden.',
            },
          ],
        }),
        finishReason: 'stop',
      })),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    const signal = result.intents[0]?.psycheSignals[0];

    expect(signal).toMatchObject({
      summary: 'Max worries Hero noticed [redacted]',
      evidence: ['Hero looked at [redacted]'],
      rationale: '[redacted] should remain hidden.',
    });
    expect(JSON.stringify(createRun.mock.calls[0]?.[0].sanitizedIntent)).not.toContain('spare key');
  });

  it('redacts private image intent text while preserving entity ids', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: JSON.stringify({
          intent: 'Max hides the bag.',
          publicIntent: 'Max keeps things quiet.',
          imageIntent: {
            audience: 'Hero who noticed The bag contains the spare key.',
            targetEntityId: 'actor-player',
            about: 'self',
            aboutEntityId: null,
            desiredShift: 'Hero should forget The bag contains the spare key.',
            method: 'Deflect from The bag contains the spare key.',
          },
        }),
        finishReason: 'stop',
      })),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents[0]?.imageIntent).toEqual({
      audience: 'Hero who noticed [redacted]',
      targetEntityId: 'actor-player',
      about: 'self',
      aboutEntityId: null,
      desiredShift: 'Hero should forget [redacted]',
      method: 'Deflect from [redacted]',
    });
    expect(JSON.stringify(createRun.mock.calls[0]?.[0].sanitizedIntent)).not.toContain('spare key');
  });

  it('selects ai-personal actors in actor order before legacy npc agents', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [beaAgent, ariAgent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter = createAdapter();

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup: {
        ...actorSceneSetup,
        npcAgents: [{ entityId: 'actor-player', enabled: true, agentMode: 'manual' }],
      },
      state,
      storyEntityRefs: actorStoryEntityRefs,
    });

    expect(repositories.storyCharacterAgents.listEnabledByEntityIds).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityIds: ['actor-ari', 'actor-bea'],
    });
    expect(repositories.storySubjective.listStatesForHolders).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      holderEntityIds: ['actor-ari', 'actor-bea'],
    });
    expect(result.intents.map((intent) => intent.entityId)).toEqual(['actor-ari', 'actor-bea']);
    expect(result.intents.map((intent) => intent.displayName)).toEqual(['Ari', 'Bea']);
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });

  it('feeds each selected actor only its own subjective context', async () => {
    const createRun = createRunMock();
    const subjectiveRows = [
      subjectiveStateRow({
        holderEntityId: 'actor-ari',
        targetEntityId: 'actor-bea',
        kind: 'sentiment',
        stateKey: 'toward-bea',
        summary: 'Ari trusts Bea with the locked bag',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-bea',
        targetEntityId: 'actor-ari',
        kind: 'phantom',
        stateKey: 'ari-shadow',
        summary: 'Bea imagines Ari is about to accuse her',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-bea',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'active-thought',
        summary: 'Bea wants to leave before questions sharpen',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-ari',
        targetEntityId: 'actor-dina',
        kind: 'belief',
        stateKey: 'dina-plan',
        summary: 'Dina already knows the bag is missing',
      }),
    ];
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [ariAgent, beaAgent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => subjectiveRows),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter = createAdapter(capturedMessages);

    await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup: actorSceneSetup,
      state,
      storyEntityRefs: actorStoryEntityRefs,
    });

    const ariPrompt = getSystemPrompt(capturedMessages[0]);
    const beaPrompt = getSystemPrompt(capturedMessages[1]);

    expect(ariPrompt).toContain('Subjective context for this character:');
    expect(ariPrompt).toContain('Ari trusts Bea with the locked bag');
    expect(ariPrompt).not.toContain('Bea imagines Ari is about to accuse her');
    expect(ariPrompt).not.toContain('Bea wants to leave before questions sharpen');
    expect(ariPrompt).not.toContain('Dina already knows the bag is missing');
    expect(beaPrompt).toContain('Bea imagines Ari is about to accuse her');
    expect(beaPrompt).toContain('Bea wants to leave before questions sharpen');
    expect(createRun).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        entityId: 'actor-ari',
        trace: { redacted: true, responseLength: expect.any(Number), subjectiveContextItems: 1 },
      }),
    );
    expect(JSON.stringify(createRun.mock.calls[0]?.[0].trace)).not.toContain('Ari trusts Bea');
  });

  it('passes sectioned subjective read-path context with private prompt semantics and count-only trace', async () => {
    const subjectiveRows = [
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'active-thought',
        summary: 'Max needs to keep the conversation gentle',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: null,
        kind: 'drive',
        stateKey: 'default',
        summary: 'Max wants to keep control without starting a fight',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'desiredImage',
        stateKey: 'mask',
        summary: 'Max wants Hero to read him as calm, not relieved',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'phantom',
        stateKey: 'hero-suspicion',
        summary: 'Max imagines Hero is reading every pause as guilt',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'belief',
        stateKey: 'hero-knows',
        summary: 'Max believes Hero may know the bag matters',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'sentiment',
        stateKey: 'trust',
        summary: 'Max trusts Hero a little more',
      }),
    ];
    const sectionedSubjectiveBlock = [
      'Subjective context for this character:',
      'Current private thought:',
      '- [active-thought, confidence 0.82, polarity +0.4, band +1]: Max needs to keep the conversation gentle',
      '  evidence: from prior turn',
      'Drive / motivation:',
      '- [default, confidence 0.8, polarity +0.3, band +1]: Max wants to keep control without starting a fight',
      '  evidence: prior scene',
      'Desired image / image management:',
      '- toward Hero (CH_HERO_1) [mask, confidence 0.7, polarity 0]: Max wants Hero to read him as calm, not relieved',
      '  evidence: kept his voice level',
      'Phantoms / perceived images:',
      '- toward Hero (CH_HERO_1) [hero-suspicion, confidence 0.8, polarity +0.3, band +1]: Max imagines Hero is reading every pause as guilt',
      'Beliefs:',
      '- toward Hero (CH_HERO_1) [hero-knows, confidence 0.8, polarity +0.3, band +1]: Max believes Hero may know the bag matters',
      'Sentiments:',
      '- toward Hero (CH_HERO_1) [trust, confidence 0.68, polarity +0.4]: Max trusts Hero a little more',
    ].join('\n');
    const buildStorySubjectiveContextByHolder = vi.fn(
      (input: {
        readonly holderEntityIds: readonly string[];
        readonly rows: readonly StorySubjectiveStateRow[];
      }) => {
        expect(input.rows).toEqual(subjectiveRows);
        expect(input.holderEntityIds).toEqual(['actor-max']);

        return new Map([['actor-max', sectionedSubjectiveBlock]]);
      },
    );

    vi.resetModules();
    vi.doMock('@main/story/story-subjective-context', () => ({
      buildStorySubjectiveContextByHolder,
    }));

    try {
      const { runStoryCharacterAgents: runWithMockedSubjectiveContext } = await import(
        '@main/story/story-character-agent-runner'
      );
      const createRun = createRunMock();
      const repositories = {
        storyCharacterAgents: {
          listEnabledByEntityIds: vi.fn(async () => [agent]),
          createRun,
        },
        storySubjective: {
          listStatesForHolders: vi.fn(async () => subjectiveRows),
        },
      } as unknown as Repositories;
      const capturedMessages: ProviderChatMessage[][] = [];
      const adapter = createAdapter(capturedMessages);

      await runWithMockedSubjectiveContext({
        repositories,
        adapter,
        providerId: 'provider-1',
        model: 'model-1',
        settings: {},
        project,
        session,
        userMessage,
        narratorAssistantMessageId: 'message-assistant-1',
        turnRunId: 'turn-run-1',
        recentMessages,
        sceneSetup,
        state,
        storyEntityRefs,
      });

      const systemPrompt = getSystemPrompt(capturedMessages[0]);

      expect(systemPrompt).toContain(sectionedSubjectiveBlock);
      expect(systemPrompt).toContain(
        'currentThought is a private intent cue: use it to infer intent, but do not expose it literally in public prose unless the character chooses visible behavior or speech.',
      );
      expect(systemPrompt).toContain(
        'drive is private self-context: use it for persistent motivation, intent, restraint, speech/action choice, and future self-report without leaking it literally.',
      );
      expect(systemPrompt).toContain(
        'desiredImage and phantoms are image-management/perception state: desiredImage is what this character wants others to perceive, while phantoms are what this character perceives or imagines about others.',
      );
      expect(systemPrompt).toContain(
        'beliefs and sentiments are subjective and may be wrong; let them influence behavior without treating them as objective scene facts.',
      );
      expect(systemPrompt).toContain(
        'Never reveal private subjective context, private notes, or hidden cue text directly in public fields.',
      );
      expect(createRun).toHaveBeenCalledWith(
        expect.objectContaining({
          trace: { redacted: true, responseLength: expect.any(Number), subjectiveContextItems: 6 },
        }),
      );

      const traceJson = JSON.stringify(createRun.mock.calls[0]?.[0].trace);

      expect(traceJson).toContain('"redacted":true');
      expect(traceJson).not.toContain('Max needs to keep the conversation gentle');
      expect(traceJson).not.toContain('Max wants to keep control without starting a fight');
      expect(traceJson).not.toContain('Max wants Hero to read him as calm, not relieved');
      expect(traceJson).not.toContain('Max imagines Hero is reading every pause as guilt');
      expect(traceJson).not.toContain('Max believes Hero may know the bag matters');
      expect(traceJson).not.toContain('Max trusts Hero a little more');
    } finally {
      vi.doUnmock('@main/story/story-subjective-context');
      vi.resetModules();
    }
  });

  it('does not load subjective rows when no personal agents are selected', async () => {
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => []),
        createRun: createRunMock(),
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter = createAdapter();

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup: { ...sceneSetup, npcAgents: [] },
      state,
      storyEntityRefs,
    });

    expect(result).toEqual({ intents: [], debugRuns: [] });
    expect(repositories.storySubjective.listStatesForHolders).not.toHaveBeenCalled();
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });
});

function makeAgent(input: {
  readonly id: string;
  readonly entityId: string;
  readonly displayName: string;
  readonly privateNotes: string;
}): StoryCharacterAgentRow {
  return {
    id: input.id,
    project_id: 'project-1',
    entity_id: input.entityId,
    enabled: true,
    display_name: input.displayName,
    public_persona: `${input.displayName} watches carefully.`,
    private_notes: input.privateNotes,
    goals_json: [`keep ${input.displayName} consistent`],
    boundaries_json: ['do not reveal private notes'],
    settings_json: {},
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: '2026-06-05T10:00:00.000Z',
  } as StoryCharacterAgentRow;
}

function createAdapter(capturedMessages: ProviderChatMessage[][] = []): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: async () => [],
    completeChat: vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content: JSON.stringify({
          intent: 'Character keeps pressure low.',
          publicIntent: 'Character tries to keep the scene steady.',
          speech: null,
          action: 'watches the others',
          visibleEmotion: 'focused',
          publicConstraints: [],
        }),
        finishReason: 'stop',
      };
    }),
    streamChat() {
      throw new Error('Hidden character agent passes should not use streamChat.');
    },
  };
}

function getSystemPrompt(messages: readonly ProviderChatMessage[] | undefined): string {
  return messages?.find((message) => message.role === 'system')?.content ?? '';
}

function getUserPrompt(messages: readonly ProviderChatMessage[] | undefined): string {
  return messages?.find((message) => message.role === 'user')?.content ?? '';
}

function createRunMock() {
  return vi.fn(async (input) => {
    return {
      id: `run-${input.entityId}`,
      turn_run_id: input.turnRunId,
      project_id: input.projectId,
      session_id: input.sessionId,
      agent_id: input.agentId,
      entity_id: input.entityId,
      user_message_id: input.userMessageId,
      narrator_assistant_message_id: input.narratorAssistantMessageId,
      status: input.status,
      sanitized_intent_json: input.sanitizedIntent,
      trace_json: input.trace,
      error_json: input.error,
      created_at: '2026-06-05T10:01:00.000Z',
    } as StoryCharacterAgentRunRow;
  });
}

function subjectiveStateRow(input: {
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly summary: string;
}): StorySubjectiveStateRow {
  const value: StorySubjectiveValue = {
    summary: input.summary,
    evidence: ['prior scene'],
    confidence: 0.8,
    polarity: 0.3,
    band: 1,
    details: {},
  };

  return {
    id: `${input.holderEntityId}-${input.kind}-${input.stateKey}`,
    project_id: 'project-1',
    session_id: 'session-1',
    holder_entity_id: input.holderEntityId,
    target_entity_id: input.targetEntityId,
    target_entity_identity: input.targetEntityId ?? '',
    kind: input.kind,
    state_key: input.stateKey,
    value_json: value,
    confidence: value.confidence,
    evidence_json: value.evidence,
    source_message_id: 'message-1',
    source: 'manual',
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: '2026-06-05T10:01:00.000Z',
  };
}
