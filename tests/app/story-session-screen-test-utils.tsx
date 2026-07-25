import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { StorySessionScreen } from '@features/story';
import type { IpcRequest, IpcResponse, StoryStreamEvent } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

export type Message = IpcResponse<'messages:listRecent'>[number];
export type MessagePage = IpcResponse<'messages:listPage'>;
export type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
export type Session = NonNullable<IpcResponse<'sessions:get'>>;
export type Choice = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];
export type StoryContextState = IpcResponse<'storyRuntime:getContextState'>;
export type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;
export type CompletionGathering = IpcResponse<'storyScenes:startCompletionGathering'>['gathering'];
export type SceneCheckpoint = IpcResponse<'storySceneCheckpoints:list'>[number];
export type SubjectiveProposalReviewResult = IpcResponse<'storyRuntime:applySubjectiveProposal'>;
export type PendingSubjectiveProposal =
  IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];
export type SubjectiveProposalReviewStatus = SubjectiveProposalReviewResult['proposal']['status'];
export type StorySessionScreenTestBridgeOptions = {
  readonly messages?: Message[];
};
export type StorySessionScreenRenderOptions = {
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onOpenCompletionReviewPage?: (() => Promise<void> | void) | undefined;
};

export const timestamp = '2026-05-25T10:00:00.000Z';
let storySessionScreenStreamListener: ((event: StoryStreamEvent) => void) | null = null;

export function session(overrides: Partial<Session> = {}): Session {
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

export function message(overrides: Partial<Message> = {}): Message {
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

export function choice(overrides: Partial<Choice> = {}): Choice {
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

export function page(messages: Message[]): MessagePage {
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

export function storyContextState(): StoryContextState {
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

export function completionReview(overrides: Partial<CompletionReview> = {}): CompletionReview {
  const review: CompletionReview = {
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
        subject: {
          kind: 'character',
          entityId: 'anna',
          label: 'Анна',
          refSlug: 'CH_ANNA_1',
        },
      },
    ],
    memoryReflections: [],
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
    canonFacts: [],
    storylineUpdates: [],
    codexExtractionIssues: [],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };

  return {
    ...review,
    ...overrides,
  };
}

// Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): все 9 секций pending
// по умолчанию, партиалов нет — «свежезапущенный» сбор.
export function completionGathering(overrides: Partial<CompletionGathering> = {}): CompletionGathering {
  const pendingSection = { status: 'pending' as const, updatedAt: timestamp };

  return {
    version: 1,
    id: 'gathering-1',
    startedAt: timestamp,
    updatedAt: timestamp,
    sourceLastMessageId: 'assistant-1',
    resumePhase: 'playing',
    turnCount: 4,
    sections: {
      'tail-checkpoint': pendingSection,
      'scene-summary': pendingSection,
      'canon-events': pendingSection,
      'canon-facts': pendingSection,
      storylines: pendingSection,
      relations: pendingSection,
      attributes: pendingSection,
      beliefs: pendingSection,
      phantoms: pendingSection,
    },
    partials: {},
    ...overrides,
  };
}

export function subjectiveProposalDebugMessage(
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

export function subjectiveProposalReviewResult(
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

export function pendingSubjectiveProposal(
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

export function sceneCheckpoint(overrides: Partial<SceneCheckpoint> = {}): SceneCheckpoint {
  return {
    id: 'checkpoint-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    content: 'Артем раздражен дорогой, а Алина старается говорить мягче.',
    rangeStartMessageId: 'user-1',
    rangeEndMessageId: 'assistant-1',
    createdAt: timestamp,
    updatedAt: timestamp,
    metadata: {
      domain: 'story-scene-checkpoint',
      formatVersion: 1,
      reviewStatus: 'pending',
      editedByUser: false,
      excludedFromCompletion: false,
      sceneId: 'scene-1',
      turnStart: 1,
      turnEnd: 2,
      messageStartId: 'user-1',
      messageEndId: 'assistant-1',
      sealed: true,
      source: 'background',
      memoryExtractComparison: [],
    },
    ...overrides,
  };
}

export function messageTrace(): MessageTrace {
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
        {
          id: 'storyWriter',
          kind: 'storyWriter',
          title: 'Писатель',
          status: 'success',
          details: { contentLength: 24 },
          payload: {
            input: { turnInstruction: 'WRITER_INSTRUCTION' },
            output: { prose: 'Финальная проза хода.' },
          },
        },
      ],
      edges: [{ from: 'contextAssembly', to: 'storyWriter' }],
    },
  };
}

export function renderStory(
  currentSession = session(),
  options: StorySessionScreenRenderOptions = {},
): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySessionScreen
        onBackToProject={options.onBackToProject}
        onOpenCompletionReviewPage={options.onOpenCompletionReviewPage}
        projectId="project-1"
        session={currentSession}
        sessionId="scene-1"
      />
    </QueryClientProvider>,
  );
}

export function getStorySessionScreenStreamListener(): ((event: StoryStreamEvent) => void) | null {
  return storySessionScreenStreamListener;
}

export type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;
export type ProviderSelections = IpcResponse<'models:getProviderSelections'>;
export type ProviderModel = ProviderSelections['selectedModels'][number];

export function providerModel(overrides: Partial<ProviderModel> = {}): ProviderModel {
  return {
    id: 'model-chat-1',
    providerId: 'provider-1',
    providerModelId: 'gpt-chat',
    displayName: 'Модель A',
    name: 'Модель A',
    modelType: 'chat',
    contextWindow: 128000,
    supportsStreaming: true,
    supportsVision: false,
    supportsEmbeddings: false,
    tokenizerProfile: { kind: 'estimated' },
    rerankerSettings: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

export function projectConfiguration(
  overrides: Partial<ProjectConfiguration> = {},
): ProjectConfiguration {
  return {
    projectId: 'project-1',
    providerId: 'provider-1',
    chatModelId: 'model-chat-1',
    embeddingModelId: null,
    rerankerModelId: null,
    prompts: { systemPrompt: '' },
    memory: {
      enabled: true,
      scopes: ['user', 'project', 'session', 'file'],
      types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
      selectedMemoryIds: [],
    },
    ...overrides,
  };
}

export function providerSelections(overrides: Partial<ProviderSelections> = {}): ProviderSelections {
  return {
    selectedModels: [
      providerModel({ id: 'model-chat-1', displayName: 'Модель A' }),
      providerModel({ id: 'model-chat-2', displayName: 'Модель B', contextWindow: 200000 }),
    ],
    defaultChatModelId: 'model-chat-1',
    defaultEmbeddingModelId: null,
    defaultRerankerModelId: null,
    ...overrides,
  };
}

export function setupStorySessionScreenTestBridge(
  options: StorySessionScreenTestBridgeOptions = {},
): void {
  useUiStore.getState().resetUiState();
  storySessionScreenStreamListener = null;
  // Посекционный сбор завершения: держим ПОСЛЕДНИЙ gathering в замыкании (сбрасывается заново при
  // каждом вызове этой функции, т.е. per-test), чтобы runCompletionSection мёржил статус ОДНОЙ
  // секции в уже накопленное состояние — как read-merge-write на сервере — а не возвращал каждый раз
  // свежий completionGathering() с остальными 8 секциями снова pending (это гонит оркестратор в
  // клиенте по кругу: он видит их «нетронутыми» и перезапускает бесконечно).
  let currentCompletionGathering: CompletionGathering = completionGathering();
  const messages = options.messages ?? [
    message({ id: 'user-1', role: 'user', content: 'Я захожу на кухню.', orderIndex: 0 }),
    message({ id: 'assistant-1', orderIndex: 1 }),
  ];

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      messages: {
        listPage: vi.fn(async () => page(messages)),
      },
      sessions: {
        get: vi.fn(async () => session()),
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
        regenerateCompletionSummary: vi.fn(async () => ({
          session: session({
            settings: {
              story: {
                sessionKind: 'scene',
                phase: 'completed',
                preparationRequired: false,
                completionReview: completionReview({
                  sceneSummary: {
                    text: 'Анна и герой договорились поговорить позже.',
                    decision: 'approved',
                  },
                }),
              },
            },
          }),
          review: completionReview({
            sceneSummary: {
              text: 'Анна и герой договорились поговорить позже.',
              decision: 'approved',
            },
          }),
          promotedMemory: [],
          approvedCanonEvents: [],
        })),
        regenerateCompletionMemoryReflection: vi.fn(async () => ({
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
          promotedMemory: [],
          approvedCanonEvents: [],
        })),
        regenerateCompletionCanonFact: vi.fn(async () => ({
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
          promotedMemory: [],
          approvedCanonEvents: [],
        })),
        regenerateCompletionStoryline: vi.fn(async () => ({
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
          promotedMemory: [],
          approvedCanonEvents: [],
        })),
        resetGenerated: vi.fn(async () => session()),
        applyCompletionReviewStep: vi.fn(
          async (input: IpcRequest<'storyScenes:applyCompletionReviewStep'>) => {
            const baseReview = completionReview();
            let nextReview: CompletionReview = baseReview;

            if (input.step === 'memory-promotions') {
              nextReview = completionReview({
                memoryPromotions: [
                  {
                    ...baseReview.memoryPromotions[0],
                    appliedMemoryItemId: 'memory-created-1',
                  },
                ],
                applied: {
                  memoryItemIds: ['memory-created-1'],
                  storyEventIds: [],
                },
              });
            }

            if (input.step === 'memory-reflections') {
              const appliedMemoryItemIds = input.memoryReflections
                .map((reflection, index) =>
                  reflection.decision === 'approved' && reflection.action !== 'reject'
                    ? `memory-reflection-created-${index + 1}`
                    : null,
                )
                .filter((id): id is string => id !== null);

              nextReview = completionReview({
                memoryPromotions: [],
                memoryReflections: input.memoryReflections.map((reflection, index) => {
                  const action = reflection.action ?? 'create';
                  const result = reflection.result ?? {
                    content: `Результат рефлексии памяти ${index + 1}.`,
                    pinned: false,
                    priority: 0,
                    type: 'note',
                  };

                  return {
                    id: reflection.id,
                    subject: reflection.existingMemory?.[0]?.subject ?? {
                      kind: 'world',
                      entityId: null,
                      label: 'мир',
                      refSlug: null,
                    },
                    topic: `Рефлексия памяти ${index + 1}`,
                    relation: 'new',
                    action,
                    existingMemory: reflection.existingMemory ?? [],
                    candidatePromotionIds: [],
                    result,
                    decision:
                      reflection.decision === 'approved' && action === 'reject'
                        ? 'rejected'
                        : reflection.decision,
                    appliedMemoryItemId:
                      reflection.decision === 'approved' && action !== 'reject'
                        ? `memory-reflection-created-${index + 1}`
                        : undefined,
                    supersededMemoryItemIds: (reflection.existingMemory ?? [])
                      .filter((memory) => memory.selectedForSupersede)
                      .map((memory) => memory.id),
                  };
                }),
                applied: {
                  memoryItemIds: appliedMemoryItemIds,
                  storyEventIds: [],
                },
              });
            }

            return {
              session: session({
                settings: {
                  story: {
                    sessionKind: 'scene',
                    phase: 'completed',
                    preparationRequired: false,
                    completionReview: nextReview,
                  },
                },
              }),
              review: nextReview,
              promotedMemory: [],
              approvedCanonEvents: [],
            };
          },
        ),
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
        finalizeCompletionReview: vi.fn(async () => {
          const baseReview = completionReview();
          const appliedReview = completionReview({
            status: 'applied',
            appliedAt: timestamp,
            sceneSummary: {
              ...baseReview.sceneSummary,
              appliedStoryEventId: 'event-scene-summary-1',
            },
            memoryPromotions: [
              {
                ...baseReview.memoryPromotions[0],
                appliedMemoryItemId: 'memory-created-1',
              },
            ],
            canonEvents: [
              {
                ...baseReview.canonEvents[0],
                appliedStoryEventId: 'event-canon-1',
              },
            ],
            applied: {
              memoryItemIds: ['memory-created-1'],
              storyEventIds: ['event-scene-summary-1', 'event-canon-1'],
            },
          });

          return {
            session: session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'completed',
                  preparationRequired: false,
                  completionReview: appliedReview,
                },
              },
            }),
            review: appliedReview,
            promotedMemory: [],
            approvedCanonEvents: [],
          };
        }),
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
        updateSceneDirection: vi.fn(
          async (input: IpcRequest<'storyScenes:updateSceneDirection'>) =>
            session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'playing',
                  preparationRequired: false,
                  sceneSetup: {
                    ...(session().settings as { story: { sceneSetup: Record<string, unknown> } })
                      .story.sceneSetup,
                    sceneDirection: {
                      tempo: input.tempo,
                      toneTags: input.toneTags ?? [],
                      notes: input.notes ?? '',
                    },
                  },
                },
              },
            }),
        ),
        getLiveSceneState: vi.fn(async () => ({
          snapshotId: null,
          positions: [],
          conditions: {},
          goals: {},
          entities: [],
        })),
        applyGmStateEdit: vi.fn(async () => ({
          snapshotId: null,
          positions: [],
          conditions: {},
          goals: {},
          entities: [],
        })),
        listSceneRevisions: vi.fn(async () => ({ scenes: [] })),
        // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): дефолтные
        // заглушки для канала — большинство тестов никогда их не вызывают (ревью уже готово), но
        // тесты панели сбора переопределяют их своими сценариями через vi.mocked(...).mockImplementation.
        // Мёржим в currentCompletionGathering (read-merge-write, как на сервере) — НЕ возвращать
        // каждый раз свежий completionGathering(), иначе клиентский оркестратор увидит остальные
        // секции «снова pending» и будет гонять их по кругу бесконечно.
        startCompletionGathering: vi.fn(async () => {
          currentCompletionGathering = completionGathering();

          return {
            session: session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'completing',
                  preparationRequired: false,
                  completionGathering: currentCompletionGathering,
                },
              },
            }),
            gathering: currentCompletionGathering,
          };
        }),
        runCompletionSection: vi.fn(
          async (input: IpcRequest<'storyScenes:runCompletionSection'>) => {
            currentCompletionGathering = {
              ...currentCompletionGathering,
              sections: {
                ...currentCompletionGathering.sections,
                [input.section]: { status: 'done', updatedAt: timestamp },
              },
              partials:
                input.section === 'scene-summary'
                  ? { ...currentCompletionGathering.partials, sceneSummary: 'Итог сцены (сбор).' }
                  : currentCompletionGathering.partials,
            };

            return {
              session: session({
                settings: {
                  story: {
                    sessionKind: 'scene',
                    phase: 'completing',
                    preparationRequired: false,
                    completionGathering: currentCompletionGathering,
                  },
                },
              }),
              gathering: currentCompletionGathering,
            };
          },
        ),
        cancelCompletionGathering: vi.fn(async () =>
          session({
            settings: {
              story: { sessionKind: 'scene', phase: 'playing', preparationRequired: false },
            },
          }),
        ),
        finalizeCompletionGathering: vi.fn(async () => ({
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
        revertScene: vi.fn(async () => ({
          removedRevisions: 0,
          archivedEntities: 0,
          archivedRelations: 0,
          deletedSubjectiveStates: 0,
          restoredTargets: 0,
          skippedDiverged: 0,
        })),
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
        revealAttribute: vi.fn(async () => null),
      },
      storySceneCheckpoints: {
        approve: vi.fn(async (input: IpcRequest<'storySceneCheckpoints:approve'>) =>
          sceneCheckpoint({
            id: input.checkpointId,
            metadata: {
              ...sceneCheckpoint().metadata,
              reviewStatus: 'approved',
            },
          }),
        ),
        exclude: vi.fn(async (input: IpcRequest<'storySceneCheckpoints:exclude'>) =>
          sceneCheckpoint({
            id: input.checkpointId,
            metadata: {
              ...sceneCheckpoint().metadata,
              excludedFromCompletion: true,
              reviewStatus: 'excluded',
            },
          }),
        ),
        list: vi.fn(async () => []),
        regenerate: vi.fn(async (input: IpcRequest<'storySceneCheckpoints:regenerate'>) =>
          sceneCheckpoint({
            id: input.checkpointId,
            metadata: {
              ...sceneCheckpoint().metadata,
              reviewStatus: 'pending',
            },
          }),
        ),
        update: vi.fn(async (input: IpcRequest<'storySceneCheckpoints:update'>) =>
          sceneCheckpoint({
            id: input.checkpointId,
            content: input.content ?? sceneCheckpoint().content,
            metadata: {
              ...sceneCheckpoint().metadata,
              editedByUser: true,
              reviewStatus: 'edited',
            },
          }),
        ),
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
        regenerateAssistantMessage: vi.fn(async () => ({
          runId: 'run-retry-1',
          userMessage: message({
            id: 'user-1',
            role: 'user',
            content: 'Я захожу на кухню.',
            orderIndex: 0,
          }),
          assistantMessage: message({
            id: 'assistant-retry-1',
            content: 'Анна продолжает сцену без сбоя.',
            orderIndex: 1,
            status: 'complete',
          }),
        })),
        cancelTurn: vi.fn(async () => ({ cancelled: true })),
        rollbackToMessage: vi.fn(
          async (input: IpcRequest<'storyRuntime:rollbackToMessage'>) => ({
            runId: 'run-edit-1',
            userMessage: message({
              id: 'user-1',
              role: 'user',
              content: input.content,
              orderIndex: 0,
            }),
            assistantMessage: message({
              id: 'assistant-edit-1',
              content: 'Нарратор отвечает на исправленный ход.',
              orderIndex: 1,
              status: 'complete',
            }),
          }),
        ),
        onStreamEvent: vi.fn((listener: (event: StoryStreamEvent) => void) => {
          storySessionScreenStreamListener = listener;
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
      projects: {
        getConfiguration: vi.fn(async () => projectConfiguration()),
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) =>
            projectConfiguration(input),
        ),
      },
      models: {
        getProviderSelections: vi.fn(async () => providerSelections()),
      },
    } satisfies Partial<ElectronBridge>,
  });
}
