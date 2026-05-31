import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  getSceneLengthSignals,
  getStoryCompletionReviewFromSession,
  getStoryCharacterAgentsDebug,
  getStoryChoiceGenerationDebug,
  getStoryChoicesFromMessage,
  getStoryMechanicsDebug,
  getStorySessionState,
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
