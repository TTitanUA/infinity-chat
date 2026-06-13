import { CheckCircle2, X } from 'lucide-react';
import type { JSX } from 'react';
import { useCallback } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import {
  filterSubjectiveInboxProposals,
  formatSubjectiveProposalApplyHintLabel,
  formatSubjectiveProposalKindLabel,
  formatSubjectiveProposalRouteLabel,
  formatSubjectiveProposalSourceLabel,
  formatSubjectiveProposalStateKeyLabel,
  formatSubjectiveProposalStatusLabel,
  getSubjectiveProposalSourceFilterOptions,
  groupSubjectiveInboxProposals,
  type PendingSubjectiveProposal,
  type SubjectiveProposalSourceFilter,
} from '../story-subjective-inbox-model';
import styles from '../StorySessionScreen.module.css';
import { formatDebugNumber } from './story-debug-display';

export type SubjectiveProposalReviewAction = 'apply' | 'reject';

export function StorySubjectiveProposalInboxDialog({
  error,
  isLoading,
  isRefreshing,
  onApply,
  onClose,
  onReject,
  onSourceFilterChange,
  proposals,
  reviewError,
  reviewPendingAction,
  reviewPendingProposalId,
  sourceFilter,
  storyEntityLabelById,
}: {
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly onApply: (proposalId: string) => void;
  readonly onClose: () => void;
  readonly onReject: (proposalId: string) => void;
  readonly onSourceFilterChange: (filter: SubjectiveProposalSourceFilter) => void;
  readonly proposals: readonly PendingSubjectiveProposal[];
  readonly reviewError: string | null;
  readonly reviewPendingAction: SubjectiveProposalReviewAction | null;
  readonly reviewPendingProposalId: string | null;
  readonly sourceFilter: SubjectiveProposalSourceFilter;
  readonly storyEntityLabelById: ReadonlyMap<string, string>;
}): JSX.Element {
  const titleId = 'story-subjective-proposal-inbox-title';
  const isAnyReviewPending = reviewPendingProposalId !== null;
  const sourceFilterOptions = getSubjectiveProposalSourceFilterOptions(proposals);
  const filteredProposals = filterSubjectiveInboxProposals(proposals, sourceFilter);
  const formatEntity = useCallback(
    (id: string | null, options?: { readonly selfLabel?: string }): string => {
      if (id === null) {
        return options?.selfLabel ?? 'self';
      }

      return storyEntityLabelById.get(id) ?? id;
    },
    [storyEntityLabelById],
  );
  const proposalGroups = groupSubjectiveInboxProposals(filteredProposals, formatEntity);

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Ревью психики сцены"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.subjectiveInbox}>
            {error ? (
              <StatusChip dotLabel={error} role="alert" tone="warning">
                {error}
              </StatusChip>
            ) : null}
            {error ? null : isLoading ? (
              <EmptyState title="Загрузка ревью" />
            ) : proposals.length === 0 ? (
              <EmptyState
                description="В этой сцене сейчас нет ожидающих субъективных изменений."
                title="Нет ожидающих ревью"
              />
            ) : (
              <>
                <div
                  aria-label="Фильтр источника субъективных предложений"
                  className={styles.subjectiveInboxFilters}
                  role="group"
                >
                  {sourceFilterOptions.map((option) => (
                    <Button
                      aria-pressed={option.id === sourceFilter}
                      key={option.id}
                      onClick={() => onSourceFilterChange(option.id)}
                      variant={option.id === sourceFilter ? 'primary' : 'ghost'}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
                {filteredProposals.length === 0 ? (
                  <EmptyState
                    description="Для выбранного источника нет ожидающих субъективных изменений."
                    title="Нет предложений в фильтре"
                  />
                ) : (
                  <div className={styles.subjectiveInboxGroupList}>
                    {proposalGroups.map((group) => (
                      <section className={styles.subjectiveInboxGroup} key={group.holderLabel}>
                        <h3 className={styles.subjectiveInboxGroupTitle}>{group.holderLabel}</h3>
                        <div className={styles.subjectiveInboxList}>
                          {group.proposals.map((proposal) => {
                            const isReviewPending = reviewPendingProposalId === proposal.id;
                            const isApplying = isReviewPending && reviewPendingAction === 'apply';
                            const isRejecting = isReviewPending && reviewPendingAction === 'reject';
                            const evidenceCount = proposal.proposedValue.evidence.length;
                            const applyHintLabel = formatSubjectiveProposalApplyHintLabel(proposal);
                            const sourceLabel = formatSubjectiveProposalSourceLabel(
                              proposal.source,
                            );
                            const statusLabel = formatSubjectiveProposalStatusLabel(
                              proposal.status,
                            );
                            const kindLabel = formatSubjectiveProposalKindLabel(proposal.kind);
                            const stateKeyLabel = formatSubjectiveProposalStateKeyLabel(
                              proposal.stateKey,
                            );
                            const routeLabel = formatSubjectiveProposalRouteLabel(
                              proposal,
                              formatEntity,
                            );

                            return (
                              <div className={styles.subjectiveInboxItem} key={proposal.id}>
                                <div className={styles.subjectiveInboxItemHeader}>
                                  <span className={styles.subjectiveInboxId}>{proposal.id}</span>
                                  <div className={styles.subjectiveInboxBadges}>
                                    <Badge tone="info">{sourceLabel}</Badge>
                                    <StatusChip dotLabel={statusLabel} tone="info">
                                      {statusLabel}
                                    </StatusChip>
                                    <Badge>{`${kindLabel} / ${stateKeyLabel}`}</Badge>
                                  </div>
                                </div>
                                <span className={styles.subjectiveInboxRoute}>{routeLabel}</span>
                                <p className={styles.subjectiveInboxSummary}>
                                  {proposal.proposedValue.summary}
                                </p>
                                <div className={styles.subjectiveInboxMetaLine}>
                                  <span>
                                    уверенность{' '}
                                    {formatDebugNumber(proposal.proposedValue.confidence)}
                                  </span>
                                  <span>подтверждений {evidenceCount}</span>
                                  {applyHintLabel ? (
                                    <Badge
                                      tone={
                                        proposal.applyHint?.effect === 'overwrite'
                                          ? 'warning'
                                          : 'success'
                                      }
                                    >
                                      {applyHintLabel}
                                    </Badge>
                                  ) : null}
                                </div>
                                {proposal.rationale.trim().length > 0 ? (
                                  <p className={styles.subjectiveInboxRationale}>
                                    {proposal.rationale}
                                  </p>
                                ) : null}
                                {proposal.status === 'pending' ? (
                                  <div className={styles.subjectiveInboxActions}>
                                    <Button
                                      disabled={isAnyReviewPending}
                                      onClick={() => onApply(proposal.id)}
                                      variant="secondary"
                                    >
                                      <CheckCircle2 aria-hidden="true" size={16} />
                                      {isApplying ? 'Применяю...' : 'Применить'}
                                    </Button>
                                    <Button
                                      disabled={isAnyReviewPending}
                                      onClick={() => onReject(proposal.id)}
                                      variant="ghost"
                                    >
                                      <X aria-hidden="true" size={16} />
                                      {isRejecting ? 'Отклоняю...' : 'Отклонить'}
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </>
            )}
            {reviewError ? (
              <StatusChip
                className={styles.subjectiveProposalError}
                dotLabel={reviewError}
                role="alert"
                tone="warning"
              >
                {reviewError}
              </StatusChip>
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          {isRefreshing && !isLoading ? (
            <span className={styles.subjectiveInboxRefresh}>Обновляю...</span>
          ) : null}
          <Button onClick={onClose} variant="secondary">
            <X aria-hidden="true" size={16} />
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
