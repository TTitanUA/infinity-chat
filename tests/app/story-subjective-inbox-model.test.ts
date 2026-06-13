import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  formatSubjectiveProposalApplyHintLabel,
  formatSubjectiveProposalKindLabel,
  formatSubjectiveProposalRouteLabel,
  formatSubjectiveProposalSourceLabel,
  formatSubjectiveProposalStateKeyLabel,
  formatSubjectiveProposalStatusLabel,
  getSubjectiveProposalSourceFilterOptions,
} from '@features/story/story-subjective-inbox-model';

type PendingSubjectiveProposal = IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];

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
  it('formats source filter options in Russian', () => {
    expect(
      getSubjectiveProposalSourceFilterOptions([
        proposal(),
        proposal({ id: 'proposal-2', source: 'extractor' }),
      ]),
    ).toEqual([
      { id: 'all', label: 'Все 2', count: 2 },
      { id: 'manual', label: 'Вручную 0', count: 0 },
      { id: 'agent', label: 'Агент 1', count: 1 },
      { id: 'system', label: 'Система 0', count: 0 },
      { id: 'extractor', label: 'Извлечение 1', count: 1 },
    ]);
  });

  it('formats proposal badges and route labels without leaking raw technical labels', () => {
    const entityLabels = new Map([
      ['character-anna', 'Анна (CH_ANNA_1)'],
      ['character-max', 'Макс (CH_MAX_1)'],
    ]);
    const formatEntity = (id: string | null): string =>
      id === null ? 'self' : (entityLabels.get(id) ?? id);

    expect(formatSubjectiveProposalSourceLabel('agent')).toBe('Агент');
    expect(formatSubjectiveProposalStatusLabel('pending')).toBe('Ожидает');
    expect(formatSubjectiveProposalKindLabel('currentThought')).toBe('Текущая мысль');
    expect(formatSubjectiveProposalStateKeyLabel('default')).toBe('основной слот');
    expect(formatSubjectiveProposalStateKeyLabel('trust')).toBe('слот: trust');
    expect(formatSubjectiveProposalRouteLabel(proposal(), formatEntity)).toBe(
      'Анна (CH_ANNA_1) -> Макс (CH_MAX_1)',
    );
    expect(
      formatSubjectiveProposalRouteLabel(
        proposal({
          kind: 'currentThought',
          targetEntityId: null,
          stateKey: 'default',
        }),
        formatEntity,
      ),
    ).toBe('Внутреннее: Анна (CH_ANNA_1)');
  });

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
