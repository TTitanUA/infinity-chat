import type { IpcResponse } from '@shared/ipc';

export type PendingSubjectiveProposal =
  IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number];

export type SubjectiveProposalSourceFilter = 'all' | 'manual' | 'agent' | 'system' | 'extractor';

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
  { id: 'all' },
  { id: 'manual' },
  { id: 'agent' },
  { id: 'system' },
  { id: 'extractor' },
] satisfies readonly {
  readonly id: SubjectiveProposalSourceFilter;
}[];

const sourceLabels = {
  agent: 'Агент',
  all: 'Все',
  extractor: 'Извлечение',
  manual: 'Вручную',
  system: 'Система',
} satisfies Record<SubjectiveProposalSourceFilter, string>;

const statusLabels = {
  applied: 'Применено',
  approved: 'Одобрено',
  pending: 'Ожидает',
  rejected: 'Отклонено',
} satisfies Record<PendingSubjectiveProposal['status'], string>;

const kindLabels = {
  belief: 'Убеждение',
  currentThought: 'Текущая мысль',
  desiredImage: 'Желаемый образ',
  drive: 'Мотивация',
  phantom: 'Фантом',
  sentiment: 'Отношение',
} satisfies Record<PendingSubjectiveProposal['kind'], string>;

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
    label: `${formatSubjectiveProposalSourceLabel(definition.id)} ${counts[definition.id]}`,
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

export function formatSubjectiveProposalSourceLabel(
  source: SubjectiveProposalSourceFilter,
): string {
  return sourceLabels[source];
}

export function formatSubjectiveProposalStatusLabel(
  status: PendingSubjectiveProposal['status'],
): string {
  return statusLabels[status];
}

export function formatSubjectiveProposalKindLabel(
  kind: PendingSubjectiveProposal['kind'],
): string {
  return kindLabels[kind];
}

export function formatSubjectiveProposalStateKeyLabel(stateKey: string): string {
  return stateKey === 'default' ? 'основной слот' : `слот: ${stateKey}`;
}

export function formatSubjectiveProposalRouteLabel(
  proposal: PendingSubjectiveProposal,
  formatEntity: (id: string | null, options?: { readonly selfLabel?: string }) => string,
): string {
  const holderLabel = formatEntity(proposal.holderEntityId);

  if (isSubjectiveProposalSelfScopedKind(proposal.kind)) {
    return `Внутреннее: ${holderLabel}`;
  }

  return `${holderLabel} -> ${formatEntity(proposal.targetEntityId, { selfLabel: 'себя' })}`;
}

function isSubjectiveProposalSelfScopedKind(kind: PendingSubjectiveProposal['kind']): boolean {
  return kind === 'currentThought' || kind === 'drive';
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
