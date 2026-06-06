import type { IpcResponse } from '@shared/ipc';

export type PendingSubjectiveProposal =
  IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];

export type SubjectiveProposalSourceFilter =
  | 'all'
  | 'manual'
  | 'agent'
  | 'system'
  | 'extractor';

export type SubjectiveProposalSourceFilterOption = {
  readonly id: SubjectiveProposalSourceFilter;
  readonly label: string;
  readonly count: number;
};

export type SubjectiveProposalInboxGroup = {
  readonly holderLabel: string;
  readonly proposals: readonly PendingSubjectiveProposal[];
};

const sourceFilterDefinitions = [
  { id: 'all', label: 'All' },
  { id: 'manual', label: 'Manual' },
  { id: 'agent', label: 'Agent' },
  { id: 'system', label: 'System' },
  { id: 'extractor', label: 'Extractor' },
] satisfies readonly {
  readonly id: SubjectiveProposalSourceFilter;
  readonly label: string;
}[];

export function getSubjectiveProposalSourceFilterOptions(
  proposals: readonly PendingSubjectiveProposal[],
): readonly SubjectiveProposalSourceFilterOption[] {
  const counts: Record<SubjectiveProposalSourceFilter, number> = {
    agent: 0,
    all: proposals.length,
    extractor: 0,
    manual: 0,
    system: 0,
  };

  proposals.forEach((proposal) => {
    if (proposal.source in counts) {
      counts[proposal.source as SubjectiveProposalSourceFilter] += 1;
    }
  });

  return sourceFilterDefinitions.map((definition) => ({
    ...definition,
    count: counts[definition.id],
    label: `${definition.label} ${counts[definition.id]}`,
  }));
}

export function filterSubjectiveInboxProposals(
  proposals: readonly PendingSubjectiveProposal[],
  filter: SubjectiveProposalSourceFilter,
): PendingSubjectiveProposal[] {
  if (filter === 'all') {
    return [...proposals];
  }

  return proposals.filter((proposal) => proposal.source === filter);
}

export function formatSubjectiveProposalApplyHintLabel(
  proposal: PendingSubjectiveProposal,
): string | null {
  if (proposal.applyHint?.effect === 'create') {
    return 'Создаст слот';
  }

  if (proposal.applyHint?.effect === 'overwrite') {
    return 'Перезапишет слот';
  }

  return null;
}

export function groupSubjectiveInboxProposals(
  proposals: readonly PendingSubjectiveProposal[],
  formatEntity: (id: string | null, options?: { readonly selfLabel?: string }) => string,
): SubjectiveProposalInboxGroup[] {
  const groups: SubjectiveProposalInboxGroup[] = [];
  const groupByHolder = new Map<string, PendingSubjectiveProposal[]>();

  proposals.forEach((proposal) => {
    const holderLabel = formatEntity(proposal.holderEntityId);
    const existing = groupByHolder.get(holderLabel);

    if (existing) {
      existing.push(proposal);
      return;
    }

    const nextGroup = [proposal];
    groupByHolder.set(holderLabel, nextGroup);
    groups.push({
      holderLabel,
      proposals: nextGroup,
    });
  });

  return groups;
}
