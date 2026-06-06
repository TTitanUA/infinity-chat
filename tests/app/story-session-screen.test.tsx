import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { StorySessionScreen } from '@features/story';
import type { IpcResponse, StoryStreamEvent } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Message = IpcResponse<'messages:listRecent'>[number];
type MessagePage = IpcResponse<'messages:listPage'>;
type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type Choice = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];
type StoryContextState = IpcResponse<'storyRuntime:getContextState'>;
type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;
type SubjectiveProposalReviewResult = IpcResponse<'storyRuntime:applySubjectiveProposal'>;
type PendingSubjectiveProposal = IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];
type SubjectiveProposalReviewStatus = SubjectiveProposalReviewResult['proposal']['status'];

const timestamp = '2026-05-25T10:00:00.000Z';
let storyStreamListener: ((event: StoryStreamEvent) => void) | null = null;

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Утро на кухне',
    status: 'active',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'playing',
        preparationRequired: false,
        sceneSetup: {
          confirmed: true,
          confirmedAt: timestamp,
          location: 'Кухня',
          participants: ['hero', 'anna'],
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
    content: 'Анна ставит чашку на стол.',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function choice(overrides: Partial<Choice> = {}): Choice {
  return {
    id: 'choice-1',
    label: 'Постучать',
    actionText: 'Я тихо стучу в дверь.',
    tags: ['careful'],
    risk: null,
    tone: 'quiet',
    mechanicHooks: {},
    rationale: null,
    createdAt: timestamp,
    ...overrides,
  };
}

function page(messages: Message[]): MessagePage {
  return {
    messages,
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: false,
      hasMoreAfter: false,
    },
  };
}

function storyContextState(): StoryContextState {
  return {
    model: {
      id: 'model-1',
      displayName: 'Story Model',
      providerModelId: 'story-model',
      source: 'project',
      contextWindow: 8192,
    },
    budget: {
      contextWindow: 8192,
      contextWindowSource: 'model',
      inputBudget: 6963,
      outputHeadroom: 1228,
    },
    usage: {
      estimatedInputTokens: 128,
      ratio: 0.018,
    },
    tokenizer: {
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    },
    segments: [
      {
        id: 'storyCanon',
        label: 'Story canon',
        tokenEstimate: 32,
        tokenCountBefore: 48,
        tokenCountAfter: 32,
        budget: 64,
        source: 'estimatedFallback',
        included: true,
      },
    ],
    preview: {
      totalInputTokens: 128,
      source: 'estimatedFallback',
      segments: [
        {
          id: 'storyCanon',
          label: 'Story canon',
          tokenEstimate: 32,
          tokenCountBefore: 48,
          tokenCountAfter: 32,
          budget: 64,
          source: 'estimatedFallback',
          included: true,
        },
      ],
      decisions: [
        {
          segmentId: 'storyCanon',
          action: 'trim',
          reason: 'trimmed to fit reservation',
        },
      ],
    },
    lastRun: null,
  };
}

function completionReview(): CompletionReview {
  return {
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
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Анна и герой договорились поговорить позже.',
      decision: 'approved',
    },
    memoryPromotions: [
      {
        id: 'memory-proposal-1',
        source: 'session-memory',
        sourceMemoryItemId: 'memory-session-1',
        content: 'Анна доверяет герою чуть больше.',
        type: 'project-state',
        priority: 1,
        pinned: false,
        confidence: 0.8,
        decision: 'approved',
      },
    ],
    canonEvents: [
      {
        id: 'canon-proposal-1',
        sourceEventId: 'event-session-1',
        summary: 'Анна оставила герою записку.',
        storyTime: 'утро',
        sceneKey: 'Утро на кухне',
        entityLinks: [],
        decision: 'approved',
      },
    ],
    patchNotes: [],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };
}

function subjectiveProposalDebugMessage(
  status: SubjectiveProposalReviewStatus = 'pending',
): Message {
  return message({
    id: 'assistant-subjective-review-debug',
    metadata: {
      story: {
        subjectiveProposals: {
          status: 'ok',
          items: [
            {
              id: 'proposal-review-1',
              holderEntityId: 'subjective-holder-anna',
              targetEntityId: 'subjective-target-max',
              kind: 'sentiment',
              stateKey: 'trust',
              summary: 'Анна доверяет Максу чуть больше.',
              confidence: 0.68,
              rationale: 'Она приняла чашку без спора.',
              status,
            },
          ],
        },
      },
    },
  });
}

function subjectiveProposalReviewResult(
  status: SubjectiveProposalReviewStatus,
): SubjectiveProposalReviewResult {
  const assistantMessage = subjectiveProposalDebugMessage(status);

  return {
    assistantMessage,
    proposal: {
      id: 'proposal-review-1',
      projectId: 'project-1',
      sessionId: 'scene-1',
      holderEntityId: 'subjective-holder-anna',
      targetEntityId: 'subjective-target-max',
      kind: 'sentiment',
      stateKey: 'trust',
      proposedValue: {
        summary: 'Анна доверяет Максу чуть больше.',
        evidence: ['Она приняла чашку без спора.'],
        confidence: 0.68,
        polarity: 0.4,
        band: 1,
        details: {},
      },
      sourceMessageId: null,
      turnRunId: 'story-run-1',
      userMessageId: 'user-1',
      assistantMessageId: 'assistant-subjective-review-debug',
      source: 'extractor',
      rationale: 'Она приняла чашку без спора.',
      status,
      createdAt: timestamp,
      resolvedAt: status === 'pending' ? null : timestamp,
    },
    state:
      status === 'applied'
        ? {
            id: 'subjective-state-1',
            projectId: 'project-1',
            sessionId: 'scene-1',
            holderEntityId: 'subjective-holder-anna',
            targetEntityId: 'subjective-target-max',
            kind: 'sentiment',
            stateKey: 'trust',
            value: {
              summary: 'Анна доверяет Максу чуть больше.',
              evidence: ['Она приняла чашку без спора.'],
              confidence: 0.68,
              polarity: 0.4,
              band: 1,
              details: {},
            },
            sourceMessageId: 'assistant-subjective-review-debug',
            source: 'extractor',
            createdAt: timestamp,
            updatedAt: timestamp,
          }
        : null,
  };
}

function pendingSubjectiveProposal(
  overrides: Partial<PendingSubjectiveProposal> = {},
): PendingSubjectiveProposal {
  return {
    ...subjectiveProposalReviewResult('applied').proposal,
    assistantMessageId: 'assistant-1',
    id: 'pending-proposal-1',
    holderEntityId: 'subjective-holder-anna',
    targetEntityId: 'subjective-target-max',
    kind: 'sentiment',
    stateKey: 'trust',
    proposedValue: {
      summary: 'Анна доверяет Максу чуть больше.',
      evidence: ['Она приняла чашку без спора.', 'Она не отвела взгляд.'],
      confidence: 0.68,
      polarity: 0.4,
      band: 1,
      details: {},
    },
    source: 'agent',
    rationale: 'Она приняла чашку без спора.',
    status: 'pending',
    resolvedAt: null,
    ...overrides,
  };
}

function messageTrace(): MessageTrace {
  return {
    id: 'trace-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    assistantMessageId: 'assistant-1',
    runId: 'run-trace-1',
    createdAt: timestamp,
    graph: {
      version: 1,
      runId: 'run-trace-1',
      projectId: 'project-1',
      sessionId: 'scene-1',
      assistantMessageId: 'assistant-1',
      createdAt: timestamp,
      nodes: [
        {
          id: 'contextAssembly',
          kind: 'contextAssembly',
          title: 'Story context assembly',
          status: 'success',
          details: {
            segmentCount: 2,
            storyCanon: true,
          },
          payload: {
            segments: [{ id: 'storyCanon', label: 'Story canon' }],
          },
        },
      ],
      edges: [],
    },
  };
}

function renderStory(currentSession = session()) {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySessionScreen projectId="project-1" session={currentSession} sessionId="scene-1" />
    </QueryClientProvider>,
  );
}

describe('StorySessionScreen', () => {
  beforeEach(() => {
    useUiStore.getState().resetUiState();
    storyStreamListener = null;
    const messages = [
      message({ id: 'user-1', role: 'user', content: 'Я захожу на кухню.', orderIndex: 0 }),
      message({ id: 'assistant-1', orderIndex: 1 }),
    ];

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        messages: {
          listPage: vi.fn(async () => page(messages)),
        },
        messageTraces: {
          get: vi.fn(async () => messageTrace()),
        },
        storyScenes: {
          complete: vi.fn(async () => ({
            session: session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'completed',
                  preparationRequired: false,
                  completionReview: completionReview(),
                },
              },
            }),
            review: completionReview(),
          })),
          getCompletionReview: vi.fn(async () => completionReview()),
          applyCompletionReview: vi.fn(async () => ({
            session: session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'completed',
                  preparationRequired: false,
                  completionReview: {
                    ...completionReview(),
                    status: 'applied',
                    appliedAt: timestamp,
                    applied: {
                      memoryItemIds: ['memory-created-1'],
                      storyEventIds: ['event-created-1'],
                    },
                  },
                },
              },
            }),
            review: {
              ...completionReview(),
              status: 'applied',
              appliedAt: timestamp,
              applied: {
                memoryItemIds: ['memory-created-1'],
                storyEventIds: ['event-created-1'],
              },
            },
            promotedMemory: [],
            approvedCanonEvents: [],
          })),
          updatePlayerRole: vi.fn(async () =>
            session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'playing',
                  preparationRequired: false,
                },
              },
            }),
          ),
        },
        storyCodex: {
          listEntities: vi.fn(async (input?: { readonly kindId?: string }) => {
            const entities = [
              {
                id: 'anna',
                projectId: 'project-1',
                kindId: 'character',
                refSlug: 'CH_ANNA_1',
                label: 'Анна',
                summary: 'Ставит чашку на стол.',
                visibility: 'assistant-visible',
                status: 'active',
                attributes: {},
                createdAt: timestamp,
                updatedAt: timestamp,
              },
              {
                id: 'subjective-holder-anna',
                projectId: 'project-1',
                kindId: 'character',
                refSlug: 'CH_ANNA_1',
                label: 'Анна',
                summary: 'Ставит чашку на стол.',
                visibility: 'assistant-visible',
                status: 'active',
                attributes: {},
                createdAt: timestamp,
                updatedAt: timestamp,
              },
              {
                id: 'subjective-target-max',
                projectId: 'project-1',
                kindId: 'character',
                refSlug: 'CH_MAX_1',
                label: 'Макс',
                summary: 'Держит недосказанное письмо.',
                visibility: 'assistant-visible',
                status: 'active',
                attributes: {},
                createdAt: timestamp,
                updatedAt: timestamp,
              },
            ];

            return input?.kindId === undefined
              ? entities
              : entities.filter((entity) => entity.id === 'anna' && entity.kindId === input.kindId);
          }),
        },
        storyRuntime: {
          applySubjectiveProposal: vi.fn(async () => subjectiveProposalReviewResult('applied')),
          approveSubjectiveProposal: vi.fn(async () => subjectiveProposalReviewResult('approved')),
          generateChoices: vi.fn(async () => ({
            assistantMessage: message({
              id: 'assistant-1',
              orderIndex: 1,
              metadata: {
                story: {
                  choices: {
                    sourceAssistantMessageId: 'assistant-1',
                    stateSnapshotId: 'snapshot-choice',
                    generatedAt: timestamp,
                    rawText: 'raw-choice-json',
                    choices: [choice()],
                  },
                },
              },
            }),
            choices: [choice()],
          })),
          onStreamEvent: vi.fn((listener: (event: StoryStreamEvent) => void) => {
            storyStreamListener = listener;
            return () => undefined;
          }),
          getContextState: vi.fn(async () => storyContextState()),
          listPendingSubjectiveProposals: vi.fn(async () => []),
          rejectSubjectiveProposal: vi.fn(async () => subjectiveProposalReviewResult('rejected')),
          sendTurn: vi.fn(async (input: IpcResponse<'storyRuntime:sendTurn'>['userMessage']) => ({
            runId: 'run-1',
            userMessage: message({
              id: 'user-2',
              role: 'user',
              content: input.content,
              orderIndex: 2,
            }),
            assistantMessage: message({
              id: 'assistant-2',
              content: 'Нарратор продолжает сцену.',
              orderIndex: 3,
            }),
          })),
        },
        chatRuntime: {
          getContextState: vi.fn(),
          onStreamEvent: vi.fn(),
          sendMessage: vi.fn(),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('loads persisted story messages without touching chat runtime', async () => {
    renderStory();

    expect(await screen.findByText('Я захожу на кухню.')).toBeInTheDocument();
    expect(screen.getByText('Анна ставит чашку на стол.')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'scene-1',
      limit: 50,
    });
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
  });

  it('sends a custom player action through story runtime', async () => {
    renderStory();

    fireEvent.change(await screen.findByLabelText('Действие игрока'), {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я спрашиваю, почему Анна не спит.',
      });
    });
  });

  it('refreshes the subjective proposal inbox count after a story turn', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([pendingSubjectiveProposal()]);

    renderStory();

    expect(await screen.findByRole('button', { name: 'Ревью психики: 0' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Действие игрока'), {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByRole('button', { name: 'Ревью психики: 1' })).toBeInTheDocument();
  });

  it('merges story stream events into the transcript', async () => {
    renderStory();

    await screen.findByText('Анна ставит чашку на стол.');

    act(() => {
      storyStreamListener?.({
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
        delta: 'Новая',
        content: 'Новая проза.',
      });
    });

    expect(await screen.findByText('Новая проза.')).toBeInTheDocument();
  });

  it('generates choices separately and selects one as the next action', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Сгенерировать варианты' }));
    expect(await screen.findByRole('button', { name: 'Постучать' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Постучать' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.generateChoices).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
      });
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я тихо стучу в дверь.',
        selectedChoiceId: 'choice-1',
      });
    });
  });

  it('only exposes choice generation on the latest completed narrator turn', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'assistant-old', orderIndex: 0, content: 'Старый ответ.' }),
        message({
          id: 'assistant-latest',
          orderIndex: 1,
          content: 'Последний ответ.',
        }),
      ]),
    );

    renderStory();

    await screen.findByText('Последний ответ.');

    expect(screen.getAllByRole('button', { name: 'Сгенерировать варианты' })).toHaveLength(1);
  });

  it('opens turn debug details from hidden mechanics and choices metadata', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-debug',
          metadata: {
            story: {
              mechanics: {
                stateBeforeSnapshotId: 'snapshot-before',
                stateAfterSnapshotId: 'snapshot-after',
                deltaId: 'delta-1',
                rejectedChanges: [{ path: 'stats.energy', reason: 'out of range' }],
                extractionRawText: '{"debug":true}',
              },
              choices: {
                sourceAssistantMessageId: 'assistant-debug',
                stateSnapshotId: 'snapshot-choice',
                generatedAt: timestamp,
                rawText: 'raw-choice-json',
                choices: [choice()],
              },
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
                    sanitizedIntent: {
                      entityId: 'character-anna',
                      displayName: 'Анна',
                      status: 'ok',
                      intent: 'Offer tea without explaining why.',
                      line: 'Хочешь чаю?',
                      feeling: 'осторожная забота',
                      noticed: 'Макс не спорит с ее заботой.',
                      imageIntent: null,
                      publicIntent: 'Offer tea without explaining why.',
                      speech: 'Хочешь чаю?',
                      action: 'подвигает чашку',
                      visibleEmotion: 'осторожная забота',
                      publicConstraints: ['не раскрывать письмо'],
                      psycheSignals: [
                        {
                          targetEntityId: 'subjective-target-max',
                          kind: 'sentiment',
                          stateKey: 'trust',
                          summary: 'Анна признает, что доверяет Максу больше.',
                          evidence: ['Макс принял чашку спокойно.'],
                          confidence: 0.82,
                          polarity: 0.4,
                          band: 1,
                          rationale: 'Его спокойствие снижает ее защиту.',
                        },
                      ],
                    },
                  },
                ],
              },
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    id: 'proposal-1',
                    holderEntityId: 'subjective-holder-anna',
                    targetEntityId: 'subjective-target-max',
                    kind: 'sentiment',
                    stateKey: 'trust',
                    summary: 'Анна доверяет Максу чуть больше.',
                    confidence: 0.68,
                    rationale: 'Она приняла чашку без спора.',
                    source: 'agent',
                    status: 'pending',
                  },
                  {
                    id: 'proposal-2',
                    holderEntityId: 'subjective-holder-max',
                    targetEntityId: null,
                    kind: 'currentThought',
                    stateKey: 'surface-thought',
                    summary: 'Макс думает о недосказанном письме.',
                    confidence: 0.51,
                    rationale: 'Он смотрит на стол слишком долго.',
                    source: 'extractor',
                    status: 'pending',
                  },
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('sceneState')).toBeInTheDocument();
    expect(within(dialog).getByText(/snapshot-before/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/snapshot-after/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/delta-1/u)).toBeInTheDocument();
    expect(screen.getByText(/out of range/u)).toBeInTheDocument();
    expect(screen.getByText(/Я тихо стучу в дверь/u)).toBeInTheDocument();
    expect(screen.getByText(/snapshot-choice/u)).toBeInTheDocument();
    expect(screen.getByText(/raw-choice-json/u)).toBeInTheDocument();
    expect(screen.getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(screen.getByText('subjectiveProposals')).toBeInTheDocument();
    expect(screen.getAllByText(/proposal-1/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/subjective-holder-anna/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/subjective-target-max/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/pending/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Анна доверяет Максу чуть больше/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/sentiment/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/0.68/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Она приняла чашку без спора/u).length).toBeGreaterThan(0);
    expect(screen.getByText('source: agent')).toBeInTheDocument();
    expect(screen.getByText('source: extractor')).toBeInTheDocument();
    expect(screen.getByText('characterAgentPsycheSignals')).toBeInTheDocument();
    expect(screen.getByText(/signal: sentiment \/ trust/u)).toBeInTheDocument();
    expect(
      screen.getByText(/summary: Анна признает, что доверяет Максу больше/u),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/target subjective-target-max \/ confidence 0.82/u),
    ).toBeInTheDocument();
    expect(screen.getByText(/careful/u)).toBeInTheDocument();
    expect(screen.getByText(/Offer tea without explaining why/u)).toBeInTheDocument();
    expect(screen.queryByText(/character-anna/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/SECRET_AGENT_NOTE/u)).not.toBeInTheDocument();
  });

  it('renders skipped subjective proposal debug without review controls', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-subjective-skipped-debug',
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'skipped',
                items: [],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(within(dialog).getByText('Состояние сцены не записано')).toBeInTheDocument();
    expect(within(dialog).queryByText('Механики не записаны')).not.toBeInTheDocument();
    expect(within(dialog).getByText('subjectiveProposals')).toBeInTheDocument();
    expect(within(dialog).getByText(/"status": "skipped"/u)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /approve|reject|утверд|отклон/i }),
    ).not.toBeInTheDocument();
  });

  it('applies a pending subjective proposal from debug details and refreshes the open block', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([subjectiveProposalDebugMessage('pending')]),
    );
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('applied'),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(within(dialog).getByRole('button', { name: 'Применить' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Отклонить' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-review-1',
      });
    });
    await waitFor(() => {
      expect(within(dialog).getAllByText(/applied/u).length).toBeGreaterThan(0);
    });
    expect(within(dialog).queryByRole('button', { name: 'Применить' })).not.toBeInTheDocument();
  });

  it('rejects a pending subjective proposal from debug details and refreshes the open block', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([subjectiveProposalDebugMessage('pending')]),
    );
    vi.mocked(window.infinity.storyRuntime.rejectSubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('rejected'),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отклонить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.rejectSubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-review-1',
      });
    });
    await waitFor(() => {
      expect(within(dialog).getAllByText(/rejected/u).length).toBeGreaterThan(0);
    });
    expect(window.infinity.storyRuntime.applySubjectiveProposal).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('button', { name: 'Отклонить' })).not.toBeInTheDocument();
  });

  it('disables subjective proposal review actions while pending and shows compact errors', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([subjectiveProposalDebugMessage('pending')]),
    );
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockRejectedValueOnce({
      userFacing: {
        code: 'conflict',
        message: 'Предложение уже обработано.',
      },
    });

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    expect(within(dialog).getByRole('button', { name: 'Применяю...' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Отклонить' })).toBeDisabled();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Предложение уже обработано.',
    );
  });

  it('opens a scene-level subjective proposal inbox with readable labels and source filters', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals).mockResolvedValueOnce([
      pendingSubjectiveProposal({
        applyHint: { effect: 'overwrite' },
      }),
      pendingSubjectiveProposal({
        id: 'pending-proposal-2',
        holderEntityId: 'subjective-holder-max',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface-thought',
        proposedValue: {
          summary: 'Макс думает о недосказанном письме.',
          evidence: [],
          confidence: 0.51,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'extractor',
        rationale: '',
        applyHint: { effect: 'create' },
      }),
      pendingSubjectiveProposal({
        id: 'pending-proposal-3',
        holderEntityId: 'unknown-holder',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'default',
        proposedValue: {
          summary: 'Неизвестный участник пытается собраться с мыслью.',
          evidence: [],
          confidence: 0.49,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'manual',
        rationale: '',
      }),
    ]);

    renderStory();

    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
      });
    });

    const inboxButton = await screen.findByRole('button', { name: 'Ревью психики: 3' });

    expect(inboxButton).toBeInTheDocument();

    fireEvent.click(inboxButton);

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByRole('button', { name: 'All 3' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Manual 1' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Agent 1' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'System 0' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Extractor 1' })).toBeInTheDocument();
    expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('pending-proposal-1')).toBeInTheDocument();
    expect(within(dialog).getByText('agent')).toBeInTheDocument();
    expect(within(dialog).getAllByText('pending')).toHaveLength(3);
    expect(within(dialog).getByText('sentiment / trust')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна (CH_ANNA_1) -> Макс (CH_MAX_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна доверяет Максу чуть больше.')).toBeInTheDocument();
    expect(within(dialog).getByText('confidence 0.68')).toBeInTheDocument();
    expect(within(dialog).getByText('evidence 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Перезапишет слот')).toBeInTheDocument();
    expect(within(dialog).getByText('Она приняла чашку без спора.')).toBeInTheDocument();
    expect(within(dialog).getByText('pending-proposal-2')).toBeInTheDocument();
    expect(within(dialog).getByText('extractor')).toBeInTheDocument();
    expect(within(dialog).getByText('currentThought / surface-thought')).toBeInTheDocument();
    expect(within(dialog).getByText('Создаст слот')).toBeInTheDocument();
    expect(within(dialog).getByText('subjective-holder-max -> self')).toBeInTheDocument();
    expect(within(dialog).getByText('unknown-holder -> self')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Agent 1' }));

    expect(within(dialog).getByText('Анна доверяет Максу чуть больше.')).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Макс думает о недосказанном письме.'),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText('Неизвестный участник пытается собраться с мыслью.'),
    ).not.toBeInTheDocument();

    const closeButtons = within(dialog).getAllByRole('button', { name: 'Закрыть' });
    const footerCloseButton = closeButtons[closeButtons.length - 1];

    expect(footerCloseButton).toBeDefined();

    fireEvent.click(footerCloseButton);
    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 3' }));

    const reopenedDialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(reopenedDialog).getByRole('button', { name: 'All 3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(reopenedDialog).getByText('Макс думает о недосказанном письме.'),
    ).toBeInTheDocument();
  });

  it('preserves proposal ids when applying from a grouped subjective proposal inbox', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals).mockResolvedValueOnce([
      pendingSubjectiveProposal(),
      pendingSubjectiveProposal({
        id: 'pending-proposal-2',
        holderEntityId: 'subjective-holder-anna',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface-thought',
        proposedValue: {
          summary: 'Анна думает о недосказанном письме.',
          evidence: [],
          confidence: 0.51,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'extractor',
        rationale: '',
      }),
    ]);
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('applied'),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 2' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();

    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Применить' })[0]);

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'pending-proposal-1',
      });
    });
  });

  it('applies a pending subjective proposal from the inbox and refreshes context and list', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([pendingSubjectiveProposal()])
      .mockResolvedValueOnce([]);
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('applied'),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'pending-proposal-1',
      });
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledTimes(2);
    });
    expect(await within(dialog).findByText('Нет ожидающих ревью')).toBeInTheDocument();
  });

  it('does not insert an unloaded source assistant message after inbox review', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([pendingSubjectiveProposal()])
      .mockResolvedValueOnce([]);
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce({
      ...subjectiveProposalReviewResult('applied'),
      assistantMessage: message({
        id: 'assistant-old-unloaded',
        content: 'Старое сообщение не должно попасть в текущий transcript.',
        orderIndex: -10,
      }),
    });

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.queryByText('Старое сообщение не должно попасть в текущий transcript.'),
    ).not.toBeInTheDocument();
  });

  it('rejects a pending subjective proposal from the inbox and refreshes only the list', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([pendingSubjectiveProposal()])
      .mockResolvedValueOnce([]);
    vi.mocked(window.infinity.storyRuntime.rejectSubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('rejected'),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отклонить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.rejectSubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'pending-proposal-1',
      });
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledTimes(1);
    expect(await within(dialog).findByText('Нет ожидающих ревью')).toBeInTheDocument();
  });

  it('shows subjective proposal inbox load errors without an empty-state fallback', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockRejectedValueOnce({
        userFacing: {
          code: 'internal',
          message: 'Не удалось прочитать очередь психики.',
        },
      })
      .mockRejectedValueOnce({
        userFacing: {
          code: 'internal',
          message: 'Не удалось прочитать очередь психики.',
        },
      });

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 0' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Не удалось прочитать очередь психики.',
    );
    expect(within(dialog).queryByText('Нет ожидающих ревью')).not.toBeInTheDocument();
  });

  it('keeps the subjective proposal inbox usable in read-only scenes with an empty state', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    );

    const inboxButton = await screen.findByRole('button', { name: 'Ревью психики: 0' });

    expect(inboxButton).not.toBeDisabled();

    fireEvent.click(inboxButton);

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByText('Нет ожидающих ревью')).toBeInTheDocument();
  });

  it('preserves non-story entity ids in legacy scene state and choice debug details', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-debug',
          metadata: {
            story: {
              mechanics: {
                physics: {
                  entityId: 'physics-body-17',
                  label: 'falling cup',
                },
                storyReference: {
                  entityId: 'character-anna',
                  refSlug: 'CH_ANNA_1',
                },
              },
              choices: {
                sourceAssistantMessageId: 'assistant-debug',
                stateSnapshotId: 'snapshot-choice',
                generatedAt: timestamp,
                rawText: 'raw-choice-json',
                choices: [
                  choice({
                    mechanicHooks: {
                      uiRoute: {
                        entityId: 'choice-route-7',
                      },
                    },
                  }),
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('sceneState')).toBeInTheDocument();
    expect(within(dialog).queryByText('Механики не записаны')).not.toBeInTheDocument();
    expect(screen.getByText(/physics-body-17/u)).toBeInTheDocument();
    expect(screen.getByText(/choice-route-7/u)).toBeInTheDocument();
    expect(screen.getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(screen.queryByText(/character-anna/u)).not.toBeInTheDocument();
  });

  it('renders agentic story debug metadata with planner composer and writer details', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-agentic-debug',
          metadata: {
            story: {
              agentic: {
                inputSplit: {
                  playerAction: 'Я ставлю чашку на стол.',
                  playerSelfReport: 'Я не показываю Анне, что начинаю ей доверять.',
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
                  },
                ],
                composer: {
                  eventFrame: {
                    outcome: 'разговор становится осторожнее',
                  },
                },
                writer: {
                  finalText: 'Анна тихо спрашивает героя, давно ли он здесь.',
                },
              },
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    id: 'proposal-manual-player-self-report',
                    holderEntityId: 'subjective-holder-hero',
                    targetEntityId: 'subjective-target-anna',
                    kind: 'sentiment',
                    stateKey: 'trust',
                    summary: 'Герой начинает доверять Анне, но скрывает это.',
                    confidence: 0.74,
                    rationale: 'Игрок прямо описал скрытое доверие.',
                    source: 'manual',
                    status: 'pending',
                  },
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(within(dialog).getByText('agentic')).toBeInTheDocument();
    expect(within(dialog).getByText(/Анна проверяет реакцию героя/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/разговор становится осторожнее/u)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Анна тихо спрашивает героя, давно ли он здесь/u),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/playerSelfReport/u)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Я не показываю Анне, что начинаю ей доверять/u),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('source: manual')).toBeInTheDocument();
    expect(within(dialog).queryByText(/character-anna/u)).not.toBeInTheDocument();
  });

  it('renders completed scenes as read-only', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    );

    expect(await screen.findByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Сгенерировать варианты' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Завершить сцену' })).not.toBeInTheDocument();
  });

  it('reopens a pending completion review for completed read-only scenes', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: completionReview(),
          },
        },
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть завершение' }));

    expect(await screen.findByRole('dialog', { name: 'Завершение сцены' })).toBeInTheDocument();
    expect(window.infinity.storyScenes.complete).not.toHaveBeenCalled();
  });

  it('opens a completion review dialog and applies edited approved proposals', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Завершить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Завершение сцены' });
    expect(window.infinity.storyScenes.complete).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });

    fireEvent.change(within(dialog).getByLabelText('Итог сцены'), {
      target: { value: 'Анна решила доверить герою записку.' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Текст памяти: Анна доверяет герою/u), {
      target: { value: 'Анна доверяет герою записку.' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Канон: Анна оставила/u }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Утвердить выбранное и завершить' }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReview).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        sceneSummary: {
          text: 'Анна решила доверить герою записку.',
          decision: 'approved',
        },
        memoryPromotions: [
          expect.objectContaining({
            id: 'memory-proposal-1',
            content: 'Анна доверяет герою записку.',
            decision: 'approved',
          }),
        ],
        canonEvents: [
          expect.objectContaining({
            id: 'canon-proposal-1',
            decision: 'rejected',
          }),
        ],
        patchNotes: [],
      });
    });
    expect(await screen.findByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
  });

  it('allows rejecting the scene summary from completion review', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Завершить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Завершение сцены' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Утвердить итог сцены' }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Утвердить выбранное и завершить' }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReview).toHaveBeenCalledWith(
        expect.objectContaining({
          sceneSummary: {
            text: 'Анна и герой договорились поговорить позже.',
            decision: 'rejected',
          },
        }),
      );
    });
  });

  it('opens the story codex drawer from the header', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть кодекс' }));

    expect(useUiStore.getState().activeOverlay).toBe('storyCodex');
  });

  it('shows character ref slugs in the scene player role selector while keeping internal option values', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: /Роль:/u }));

    const characterSelect = await screen.findByRole('combobox', { name: 'Персонаж игрока' });
    const annaOption = await within(characterSelect).findByRole('option', {
      name: 'Анна (CH_ANNA_1)',
    });

    expect(annaOption).toHaveValue('anna');
    expect(within(characterSelect).queryByRole('option', { name: 'Анна' })).not.toBeInTheDocument();
  });

  it('opens story context and trace diagnostics without touching chat context state', async () => {
    renderStory();

    const contextButton = await screen.findByRole('button', { name: /Контекст сцены: 2%/i });

    expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });
    expect(window.infinity.chatRuntime.getContextState).not.toHaveBeenCalled();

    fireEvent.click(contextButton);
    const contextDialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

    expect(within(contextDialog).getAllByText('Story canon').length).toBeGreaterThan(0);

    const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }));

    const traceDialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    expect(await within(traceDialog).findByText('Story context assembly')).toBeInTheDocument();
    expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'assistant-1',
      sessionId: 'scene-1',
    });
  });

  it('keeps the story context action disabled while context state is loading', async () => {
    vi.mocked(window.infinity.storyRuntime.getContextState).mockReturnValueOnce(
      new Promise<StoryContextState>(() => undefined),
    );

    renderStory();

    const contextButton = await screen.findByRole('button', {
      name: 'Контекст сцены: загрузка',
    });

    expect(contextButton).toBeDisabled();

    fireEvent.click(contextButton);

    expect(screen.queryByRole('dialog', { name: 'Контекст сессии' })).not.toBeInTheDocument();
  });
});
