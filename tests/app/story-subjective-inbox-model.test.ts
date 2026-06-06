import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { formatSubjectiveProposalApplyHintLabel } from '@features/story/story-subjective-inbox-model';

type PendingSubjectiveProposal =
  IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];

const timestamp = '2026-05-25T10:00:00.000Z';

function proposal(overrides: Partial<PendingSubjectiveProposal> = {}): PendingSubjectiveProposal {
  return {
    id: 'proposal-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    holderEntityId: 'character-anna',
    targetEntityId: 'character-max',
    kind: 'sentiment',
    stateKey: 'trust',
    proposedValue: {
      summary: 'Анна доверяет Максу чуть больше.',
      evidence: [],
      confidence: 0.72,
      polarity: 0.4,
      band: 1,
      details: {},
    },
    sourceMessageId: null,
    turnRunId: 'run-1',
    userMessageId: 'message-user-1',
    assistantMessageId: 'message-assistant-1',
    source: 'agent',
    rationale: '',
    status: 'pending',
    createdAt: timestamp,
    resolvedAt: null,
    ...overrides,
  };
}

describe('story subjective inbox model', () => {
  it('formats readable apply hint labels while preserving legacy proposals', () => {
    expect(formatSubjectiveProposalApplyHintLabel(proposal())).toBeNull();
    expect(
      formatSubjectiveProposalApplyHintLabel(
        proposal({
          applyHint: { effect: 'create' },
        }),
      ),
    ).toBe('Создаст слот');
    expect(
      formatSubjectiveProposalApplyHintLabel(
        proposal({
          applyHint: { effect: 'overwrite' },
        }),
      ),
    ).toBe('Перезапишет слот');
  });
});
