import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  getSceneLengthSignals,
  getStoryCompletionReviewFromSession,
  getStoryAgenticDebug,
  getStoryCharacterAgentsDebug,
  getStoryChoiceGenerationDebug,
  getStoryAmbientNudge,
  getStoryChoicesFromMessage,
  getStoryCompletionGatheringFromSession,
  getStoryMechanicsDebug,
  getStoryNarrativeQualityDebug,
  getStorySessionState,
  isStoryAmbientTurnMessage,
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
      isCompleting: false,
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
      isCompleting: false,
    });
  });

  it('marks the completing phase (posectional completion gathering) as not playable but not read-only', () => {
    expect(
      getStorySessionState(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completing',
              preparationRequired: false,
            },
          },
        }),
      ),
    ).toMatchObject({
      phase: 'completing',
      isPlayable: false,
      isReadOnly: false,
      isCompleting: true,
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

  it('reads the in-progress completion gathering from a completing scene, and null otherwise', () => {
    const allPending = { status: 'pending' as const, updatedAt: timestamp };

    expect(
      getStoryCompletionGatheringFromSession(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completing',
              preparationRequired: false,
              completionGathering: {
                version: 1,
                id: 'gathering-1',
                startedAt: timestamp,
                updatedAt: timestamp,
                sourceLastMessageId: 'assistant-1',
                resumePhase: 'playing',
                turnCount: 3,
                sections: {
                  'tail-checkpoint': allPending,
                  'scene-summary': allPending,
                  'canon-events': allPending,
                  'canon-facts': allPending,
                  storylines: allPending,
                  relations: allPending,
                  attributes: allPending,
                  beliefs: allPending,
                  phantoms: allPending,
                },
                partials: {},
              },
            },
          },
        }),
      ),
    ).toMatchObject({ id: 'gathering-1', turnCount: 3 });

    expect(getStoryCompletionGatheringFromSession(session())).toBeNull();
  });

  it('B4/А1: detects the ambient (autonomous) user turn for the «время идёт» divider', () => {
    // Синтетическое user-сообщение ambient-хода: пустой ввод + turnKind:'autonomous'.
    expect(
      isStoryAmbientTurnMessage(
        message({ role: 'user', content: '', metadata: { story: { turnKind: 'autonomous' } } }),
      ),
    ).toBe(true);
    // Обычный ход игрока — не ambient.
    expect(
      isStoryAmbientTurnMessage(
        message({ role: 'user', content: 'Я вхожу.', metadata: { story: { turnKind: 'player-action' } } }),
      ),
    ).toBe(false);
    // Нет story-метаданных — не ambient.
    expect(isStoryAmbientTurnMessage(message({ role: 'user', metadata: {} }))).toBe(false);
    // Ассистент с autonomous в метаданных не считается ambient-разделителем (гейт по роли user).
    expect(
      isStoryAmbientTurnMessage(
        message({ role: 'assistant', metadata: { story: { turnKind: 'autonomous' } } }),
      ),
    ).toBe(false);
  });

  it('B4/А3: reads the ambient preemption nudge from narrator metadata (label + reason)', () => {
    expect(
      getStoryAmbientNudge(
        message({
          role: 'assistant',
          metadata: { story: { ambientNudge: { entityId: 'dorn', label: 'Дорн', reason: 'agenda' } } },
        }),
      ),
    ).toEqual({ entityId: 'dorn', label: 'Дорн', reason: 'agenda' });
    // reason по умолчанию 'agenda', если пришло что-то иное.
    expect(
      getStoryAmbientNudge(
        message({ metadata: { story: { ambientNudge: { entityId: 'x', label: 'Икс', reason: 'weird' } } } }),
      )?.reason,
    ).toBe('agenda');
    // null-нудж или отсутствие → null.
    expect(getStoryAmbientNudge(message({ metadata: { story: { ambientNudge: null } } }))).toBeNull();
    expect(getStoryAmbientNudge(message({ metadata: {} }))).toBeNull();
    // Неполный нудж (без label) → null.
    expect(
      getStoryAmbientNudge(message({ metadata: { story: { ambientNudge: { entityId: 'x' } } } })),
    ).toBeNull();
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

  it.each([
    ['privatePrompt', { privatePrompt: 'SECRET_AGENT_PROMPT' }],
    ['privateReasoning', { privateReasoning: 'SECRET_AGENT_REASONING' }],
    ['rawProviderPrompt', { rawProviderPrompt: 'SECRET_PROVIDER_PROMPT' }],
    ['messages', { messages: [{ role: 'system', content: 'SECRET_AGENT_MESSAGE' }] }],
    ['trace', { trace: { prompt: 'SECRET_AGENT_TRACE' } }],
  ])('rejects character-agent debug metadata containing %s fields', (_label, privateFields) => {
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
                    refSlug: 'CH_ANNA_1',
                    displayName: 'Анна',
                    status: 'ok',
                    publicIntent: 'Offer tea',
                    ...privateFields,
                  },
                ],
              },
            },
          },
        }),
      ),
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

  it('reads sanitized narrative quality warning metadata', () => {
    expect(
      getStoryNarrativeQualityDebug(
        message({
          metadata: {
            story: {
              narrativeQuality: {
                status: 'warning',
                signals: [
                  {
                    id: 'too-short',
                    severity: 'warning',
                    message: '  Ответ слишком короткий.  ',
                  },
                  {
                    id: 'chatty-assistant',
                    severity: 'info',
                    message: 'Ответ начинается как чат-помощник.',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toEqual({
      status: 'warning',
      signals: [
        {
          id: 'too-short',
          severity: 'warning',
          message: 'Ответ слишком короткий.',
        },
        {
          id: 'chatty-assistant',
          severity: 'info',
          message: 'Ответ начинается как чат-помощник.',
        },
      ],
    });
  });

  it('rejects malformed and private narrative quality metadata', () => {
    expect(
      getStoryNarrativeQualityDebug(
        message({
          metadata: {
            story: {
              narrativeQuality: {
                status: 'ok',
                signals: [],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStoryNarrativeQualityDebug(
        message({
          metadata: {
            story: {
              narrativeQuality: {
                status: 'warning',
                signals: [
                  {
                    id: 'unknown-signal',
                    severity: 'warning',
                    message: 'Unknown signal.',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStoryNarrativeQualityDebug(
        message({
          metadata: {
            story: {
              narrativeQuality: {
                status: 'warning',
                rawPrompt: 'SECRET_PROVIDER_PROMPT',
                signals: [
                  {
                    id: 'too-short',
                    severity: 'warning',
                    message: 'Ответ слишком короткий.',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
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
