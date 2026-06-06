import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  getSceneLengthSignals,
  getStoryCompletionReviewFromSession,
  getStoryAgenticDebug,
  getStoryCharacterAgentsDebug,
  getStoryChoiceGenerationDebug,
  getStoryChoicesFromMessage,
  getStoryMechanicsDebug,
  getStorySessionState,
  getStorySubjectiveProposalsDebug,
} from '@features/story/story-session-model';

type Message = IpcResponse<'messages:listRecent'>[number];
type Session = NonNullable<IpcResponse<'sessions:get'>>;

const timestamp = '2026-05-25T10:00:00.000Z';

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Сцена',
    status: 'active',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        sceneSetup: {
          confirmed: true,
          confirmedAt: timestamp,
          location: 'Кухня',
          participants: ['hero'],
          npcAgents: [],
          openingSituation: 'Чайник свистит.',
          possibleDevelopments: [],
          softLengthTarget: {
            unit: 'turns',
            value: 2,
            note: '',
          },
          references: {
            fileIds: [],
            memoryItemIds: [],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      },
    },
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Тихий ответ нарратора.',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('story session model', () => {
  it('parses playable and draft story session state from session settings', () => {
    expect(getStorySessionState(session())).toMatchObject({
      phase: 'ready',
      preparationRequired: false,
      isPlayable: true,
      isReadOnly: false,
    });
    expect(
      getStorySessionState(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'draft',
              preparationRequired: true,
            },
          },
        }),
      ),
    ).toMatchObject({
      phase: 'draft',
      preparationRequired: true,
      isPlayable: false,
    });
  });

  it('reads stored completion review from completed story session settings', () => {
    expect(
      getStoryCompletionReviewFromSession(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              completedAt: timestamp,
              completionReview: {
                version: 1,
                id: 'review-1',
                status: 'pending',
                projectId: 'project-1',
                sessionId: 'scene-1',
                createdAt: timestamp,
                updatedAt: timestamp,
                completedAt: timestamp,
                source: {
                  lastMessageId: 'assistant-1',
                  stateSnapshotId: null,
                  summaryId: null,
                },
                sceneSummary: {
                  text: 'Сцена завершилась тихим обещанием.',
                  decision: 'approved',
                },
                memoryPromotions: [],
                canonEvents: [],
                patchNotes: [],
                applied: {
                  memoryItemIds: [],
                  storyEventIds: [],
                },
              },
            },
          },
        }),
      ),
    ).toMatchObject({
      id: 'review-1',
      status: 'pending',
    });
  });

  it('reads generated choices from message metadata and ignores malformed metadata', () => {
    const choiceMessage = message({
      metadata: {
        story: {
          choices: {
            sourceAssistantMessageId: 'message-1',
            stateSnapshotId: 'snapshot-after',
            generatedAt: timestamp,
            rawText: '{"choices":[]}',
            choices: [
              {
                id: 'choice-1',
                label: 'Постучать',
                actionText: 'Я тихо стучу.',
                tags: ['careful'],
                risk: null,
                tone: 'quiet',
                mechanicHooks: { trust: 1 },
                rationale: 'Проверить доверие.',
                createdAt: timestamp,
              },
            ],
          },
        },
      },
    });

    expect(getStoryChoicesFromMessage(choiceMessage)).toEqual([
      expect.objectContaining({
        id: 'choice-1',
        actionText: 'Я тихо стучу.',
        mechanicHooks: { trust: 1 },
      }),
    ]);
    expect(getStoryChoiceGenerationDebug(choiceMessage)).toMatchObject({
      sourceAssistantMessageId: 'message-1',
      stateSnapshotId: 'snapshot-after',
      rawText: '{"choices":[]}',
      choices: [
        expect.objectContaining({
          tags: ['careful'],
          mechanicHooks: { trust: 1 },
          rationale: 'Проверить доверие.',
        }),
      ],
    });
    expect(
      getStoryChoicesFromMessage(message({ metadata: { story: { choices: 'bad' } } })),
    ).toEqual([]);
    expect(
      getStoryChoiceGenerationDebug(message({ metadata: { story: { choices: 'bad' } } })),
    ).toBeNull();
  });

  it('reads mechanics debug metadata without requiring a fixed schema', () => {
    expect(
      getStoryMechanicsDebug(
        message({
          metadata: {
            story: {
              mechanics: {
                stateBeforeSnapshotId: 'snapshot-before',
                stateAfterSnapshotId: 'snapshot-after',
                deltaId: 'delta-1',
                rejectedChanges: [{ path: 'stats.energy', reason: 'out of range' }],
                extractionRawText: '{"debug":true}',
              },
            },
          },
        }),
      ),
    ).toMatchObject({
      stateBeforeSnapshotId: 'snapshot-before',
      stateAfterSnapshotId: 'snapshot-after',
      deltaId: 'delta-1',
      rejectedChanges: [{ path: 'stats.energy', reason: 'out of range' }],
    });
    expect(getStoryMechanicsDebug(message({ metadata: { story: { mechanics: [] } } }))).toBeNull();
  });

  it('reads sanitized character agent debug and rejects private fields', () => {
    const agentDebug = getStoryCharacterAgentsDebug(
      message({
        metadata: {
          story: {
            characterAgents: {
              runs: [
                {
                  runId: 'agent-run-1',
                  entityId: 'character-anna',
                  refSlug: 'CH_ANNA_1',
                  displayName: 'Анна',
                  status: 'ok',
                  publicIntent: 'Offer tea without explaining why.',
                  speech: 'Хочешь чаю?',
                  action: 'подвигает чашку',
                  visibleEmotion: 'осторожная забота',
                  publicConstraints: ['не раскрывать письмо'],
                },
              ],
            },
          },
        },
      }),
    );

    expect(agentDebug).toEqual({
      runs: [
        expect.objectContaining({
          runId: 'agent-run-1',
          refSlug: 'CH_ANNA_1',
          publicIntent: 'Offer tea without explaining why.',
        }),
      ],
    });
    expect(
      getStoryCharacterAgentsDebug(
        message({
          metadata: {
            story: {
              characterAgents: {
                runs: [
                  {
                    runId: 'agent-run-1',
                    entityId: 'character-anna',
                    displayName: 'Анна',
                    status: 'ok',
                    publicIntent: 'Offer tea',
                    privateNotes: 'SECRET_MODEL_NOTE',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStoryCharacterAgentsDebug(message({ metadata: { story: { characterAgents: [] } } })),
    ).toBeNull();
  });

  it('reads sanitized agentic debug metadata without requiring a fixed schema', () => {
    const agenticDebug = getStoryAgenticDebug(
      message({
        metadata: {
          story: {
            agentic: {
              inputSplit: {
                playerAction: 'Я ставлю чашку на стол.',
                oocDirective: 'Удержать напряжение.',
              },
              planner: {
                beat: 'Анна проверяет реакцию героя.',
                focusActors: ['CH_ANNA_1'],
                tone: 'quiet tension',
              },
              personalAgents: [
                {
                  runId: 'agent-run-1',
                  entityId: 'character-anna',
                  refSlug: 'CH_ANNA_1',
                  intent: 'Понять, заметил ли герой паузу.',
                  line: 'Ты давно здесь?',
                  feeling: 'настороженность',
                  noticed: 'герой избегает взгляда',
                },
              ],
              composer: {
                eventFrame: {
                  order: ['player', 'CH_ANNA_1'],
                  outcome: 'разговор становится осторожнее',
                },
              },
              writer: {
                finalText: 'Анна тихо спрашивает героя, давно ли он здесь.',
              },
            },
          },
        },
      }),
    );

    expect(agenticDebug).toMatchObject({
      planner: {
        beat: 'Анна проверяет реакцию героя.',
        focusActors: ['CH_ANNA_1'],
      },
      personalAgents: [
        expect.objectContaining({
          refSlug: 'CH_ANNA_1',
          intent: 'Понять, заметил ли герой паузу.',
          line: 'Ты давно здесь?',
        }),
      ],
      composer: {
        eventFrame: {
          outcome: 'разговор становится осторожнее',
        },
      },
      writer: {
        finalText: 'Анна тихо спрашивает героя, давно ли он здесь.',
      },
    });
    expect(getStoryAgenticDebug(message({ metadata: { story: { agentic: [] } } }))).toBeNull();
  });

  it('reads sanitized subjective proposal debug metadata', () => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                quality: {
                  input: 2,
                  kept: 2,
                  suppressed: { confidence: 0, weak: 0, cap: 0 },
                  bySource: { manual: 0, agent: 1, extractor: 1, system: 0 },
                  byKind: { sentiment: 1, currentThought: 1 },
                },
                items: [
                  {
                    id: 'proposal-1',
                    holderEntityId: 'character-anna',
                    targetEntityId: 'character-max',
                    kind: 'sentiment',
                    stateKey: 'trust',
                    summary: 'Анна доверяет Максу чуть больше.',
                    confidence: 0.72,
                    rationale: 'Она приняла чашку без спора.',
                    source: 'agent',
                    status: 'pending',
                  },
                  {
                    id: 'proposal-2',
                    holderEntityId: 'character-anna',
                    targetEntityId: null,
                    kind: 'currentThought',
                    stateKey: 'default',
                    summary: 'Анна снова думает о письме.',
                    confidence: 0.66,
                    source: 'extractor',
                    status: 'pending',
                    currentThoughtLifecycle: 'refocused',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toEqual({
      status: 'ok',
      quality: {
        input: 2,
        kept: 2,
        suppressed: { confidence: 0, weak: 0, cap: 0 },
        bySource: { manual: 0, agent: 1, extractor: 1, system: 0 },
        byKind: { sentiment: 1, currentThought: 1 },
      },
      items: [
        {
          id: 'proposal-1',
          holderEntityId: 'character-anna',
          targetEntityId: 'character-max',
          kind: 'sentiment',
          stateKey: 'trust',
          summary: 'Анна доверяет Максу чуть больше.',
          confidence: 0.72,
          rationale: 'Она приняла чашку без спора.',
          source: 'agent',
          status: 'pending',
        },
        {
          id: 'proposal-2',
          holderEntityId: 'character-anna',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          summary: 'Анна снова думает о письме.',
          confidence: 0.66,
          source: 'extractor',
          status: 'pending',
          currentThoughtLifecycle: 'refocused',
        },
      ],
    });
  });

  it('rejects unsafe currentThought lifecycle debug metadata', () => {
    const baseItem = {
      id: 'proposal-current-thought',
      holderEntityId: 'character-anna',
      targetEntityId: null,
      kind: 'currentThought',
      stateKey: 'default',
      summary: 'Анна думает о письме.',
      confidence: 0.6,
      status: 'pending',
    };

    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    ...baseItem,
                    currentThoughtLifecycle: 'stale',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    ...baseItem,
                    currentThoughtLifecycle: 'expired',
                    details: { currentThoughtLifecycle: 'expired' },
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('rejects subjective proposal quality debug metadata with payload or private fields', () => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [],
                quality: {
                  input: 1,
                  kept: 0,
                  suppressed: { confidence: 1, weak: 0, cap: 0 },
                  bySource: { manual: 0, agent: 0, extractor: 1, system: 0 },
                  byKind: { sentiment: 1 },
                  rejectedDrafts: [
                    {
                      summary: 'SECRET_SUPPRESSED_SUMMARY',
                    },
                  ],
                },
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [],
                quality: {
                  input: 1,
                  kept: 0,
                  suppressed: { confidence: 1, weak: 0, cap: 0 },
                  bySource: { manual: 0, agent: 0, extractor: 1, system: 0 },
                  byKind: { sentiment: 1 },
                  rawRejectedDraft: 'SECRET_RAW_SUBJECTIVE_PAYLOAD',
                },
              },
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it.each([
    ['privateNotes', { privateNotes: 'SECRET_SUBJECTIVE_NOTE' }],
    ['rawPrompt', { rawPrompt: 'SECRET_SUBJECTIVE_PROMPT' }],
    ['rawResponse', { rawResponse: 'SECRET_SUBJECTIVE_RESPONSE' }],
    ['providerRaw', { providerRaw: 'SECRET_SUBJECTIVE_PROVIDER_RAW' }],
    ['messages', { messages: [{ role: 'system', content: 'SECRET_SUBJECTIVE_CONTEXT' }] }],
    ['trace', { trace: { raw: 'SECRET_SUBJECTIVE_TRACE' } }],
  ])('rejects subjective proposal debug metadata containing %s fields', (_label, extra) => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    id: 'proposal-private-field',
                    holderEntityId: 'character-anna',
                    targetEntityId: null,
                    kind: 'currentThought',
                    stateKey: 'surface-thought',
                    summary: 'Анна думает о письме.',
                    confidence: 0.6,
                    status: 'pending',
                    ...extra,
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('rejects malformed subjective proposal debug while preserving legacy messages', () => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    holderEntityId: 'character-anna',
                    targetEntityId: null,
                    kind: 'belief',
                    stateKey: 'door',
                    summary: 'Анна считает дверь закрытой.',
                    confidence: 'high',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(getStorySubjectiveProposalsDebug(message())).toBeNull();
  });

  it.each([
    ['private', { private: { notes: 'SECRET_AGENTIC_NOTE' } }],
    ['privateNotes', { planner: { privateNotes: 'SECRET_AGENTIC_NOTE' } }],
    ['privateReasoning', { composer: { privateReasoning: 'SECRET_AGENTIC_NOTE' } }],
    ['rawPrompt-like', { writer: { rawPlannerPrompt: 'SECRET_AGENTIC_PROMPT' } }],
  ])('rejects agentic debug metadata containing %s fields', (_label, agentic) => {
    expect(
      getStoryAgenticDebug(
        message({
          metadata: {
            story: {
              agentic,
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('computes advisory length signals from messages and scene target', () => {
    const signals = getSceneLengthSignals(
      [
        message({ id: 'user-1', role: 'user', content: 'Первое действие.', orderIndex: 0 }),
        message({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Первый тихий ответ.',
          metadata: { story: { mechanics: { deltaId: 'delta-1' } } },
          orderIndex: 1,
        }),
        message({ id: 'user-2', role: 'user', content: 'Второе действие.', orderIndex: 2 }),
      ],
      session(),
    );

    expect(signals).toMatchObject({
      assistantWordCount: 3,
      stateDeltaCount: 1,
      targetUnit: 'turns',
      targetValue: 2,
      userTurnCount: 2,
      status: 'wrap',
    });
  });
});
