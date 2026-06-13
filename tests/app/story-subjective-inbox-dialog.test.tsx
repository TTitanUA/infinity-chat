import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySubjectiveProposalInboxDialog } from '@features/story/session/StorySubjectiveProposalInboxDialog';
import type {
  PendingSubjectiveProposal,
  SubjectiveProposalSourceFilter,
} from '@features/story/story-subjective-inbox-model';

const timestamp = '2026-05-25T10:00:00.000Z';

function pendingSubjectiveProposal(
  overrides: Partial<PendingSubjectiveProposal> = {},
): PendingSubjectiveProposal {
  return {
    id: 'pending-proposal-1',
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
    assistantMessageId: 'assistant-1',
    source: 'agent',
    rationale: 'Она приняла чашку без спора.',
    status: 'pending',
    createdAt: timestamp,
    resolvedAt: null,
    applyHint: null,
    ...overrides,
  };
}

function renderDialog(input?: {
  readonly onApply?: (proposalId: string) => void;
  readonly onSourceFilterChange?: (filter: SubjectiveProposalSourceFilter) => void;
  readonly proposals?: readonly PendingSubjectiveProposal[];
  readonly sourceFilter?: SubjectiveProposalSourceFilter;
}) {
  return render(
    <StorySubjectiveProposalInboxDialog
      error={null}
      isLoading={false}
      isRefreshing={false}
      onApply={input?.onApply ?? vi.fn()}
      onClose={vi.fn()}
      onReject={vi.fn()}
      onSourceFilterChange={input?.onSourceFilterChange ?? vi.fn()}
      proposals={
        input?.proposals ?? [
          pendingSubjectiveProposal(),
          pendingSubjectiveProposal({
            id: 'pending-proposal-2',
            holderEntityId: 'subjective-holder-anna',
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
            targetEntityId: null,
            rationale: '',
          }),
        ]
      }
      reviewError={null}
      reviewPendingAction={null}
      reviewPendingProposalId={null}
      sourceFilter={input?.sourceFilter ?? 'all'}
      storyEntityLabelById={
        new Map([
          ['subjective-holder-anna', 'Анна (CH_ANNA_1)'],
          ['subjective-target-max', 'Макс (CH_MAX_1)'],
        ])
      }
    />,
  );
}

describe('StorySubjectiveProposalInboxDialog', () => {
  it('groups proposals by holder label and applies the original proposal id', () => {
    const onApply = vi.fn();

    renderDialog({ onApply });

    const dialog = screen.getByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна доверяет Максу чуть больше.')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна (CH_ANNA_1) -> Макс (CH_MAX_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Внутреннее: Анна (CH_ANNA_1)')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Агент').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('Ожидает').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('Отношение / слот: trust')).toBeInTheDocument();
    expect(within(dialog).getByText('Текущая мысль / слот: surface-thought')).toBeInTheDocument();
    expect(within(dialog).getByText('уверенность 0.68')).toBeInTheDocument();
    expect(within(dialog).getByText('подтверждений 1')).toBeInTheDocument();
    expect(within(dialog).queryByText('self')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('confidence 0.68')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('evidence 1')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Применить' })[0]);

    expect(onApply).toHaveBeenCalledWith('pending-proposal-1');
  });

  it('emits source filter changes and renders only selected source proposals', () => {
    const onSourceFilterChange = vi.fn();

    renderDialog({ onSourceFilterChange, sourceFilter: 'extractor' });

    const dialog = screen.getByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByText('Анна думает о недосказанном письме.')).toBeInTheDocument();
    expect(within(dialog).queryByText('Анна доверяет Максу чуть больше.')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Агент 1' }));

    expect(onSourceFilterChange).toHaveBeenCalledWith('agent');
  });
});
