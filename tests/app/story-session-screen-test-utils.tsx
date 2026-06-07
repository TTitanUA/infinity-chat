import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createInfinityQueryClient } from '@app/query';
import { StorySessionScreen } from '@features/story';
import type { IpcResponse } from '@shared/ipc';

export type Message = IpcResponse<'messages:listRecent'>[number];
export type MessagePage = IpcResponse<'messages:listPage'>;
export type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
export type Session = NonNullable<IpcResponse<'sessions:get'>>;
export type Choice = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];
export type StoryContextState = IpcResponse<'storyRuntime:getContextState'>;
export type CompletionReview = NonNullable<IpcResponse<'storyScenes:getCompletionReview'>>;
export type SubjectiveProposalReviewResult =
  IpcResponse<'storyRuntime:applySubjectiveProposal'>;
export type PendingSubjectiveProposal =
  IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];
export type SubjectiveProposalReviewStatus =
  SubjectiveProposalReviewResult['proposal']['status'];

export const timestamp = '2026-05-25T10:00:00.000Z';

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

export function completionReview(): CompletionReview {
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
      ],
      edges: [],
    },
  };
}

export function renderStory(currentSession = session()): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySessionScreen projectId="project-1" session={currentSession} sessionId="scene-1" />
    </QueryClientProvider>,
  );
}
