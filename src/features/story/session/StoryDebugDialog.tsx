import { CheckCircle2, X } from 'lucide-react';
import { Fragment, type JSX, type ReactNode } from 'react';
import type { ChatMessage } from '@features/chat/chat-message-model';
import type { UserFacingError } from '@shared/ipc';
import {
  Badge,
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import {
  getStoryAgenticDebug,
  getStoryCharacterAgentsDebug,
  getStoryChoiceGenerationDebug,
  getStoryMechanicsDebug,
  getStoryNarrativeQualityDebug,
  getStoryNarrativeQualitySummary,
  getStorySubjectiveProposalsDebug,
  getStoryTurnV2Debug,
  type StoryCharacterAgentsDebug,
  type StorySubjectiveProposalsDebug,
} from '../story-session-model';
import styles from '../StorySessionScreen.module.css';
import {
  formatDebugNumber,
  formatDebugValue,
  readCharacterAgentDebugPsycheSignals,
} from './story-debug-display';
import { buildStoryCharacterAgentDebugRows } from './story-character-agent-debug-model';
import { buildStoryDebugSections, type StoryDebugSection } from './story-debug-sections-model';
import { StoryGmPanel } from './StoryGmPanel';

type SubjectiveProposalReviewAction = 'apply' | 'reject';

export function StoryDebugDialog({
  messages,
  message,
  onApplySubjectiveProposal,
  onClose,
  onRejectSubjectiveProposal,
  subjectiveProposalError,
  subjectiveProposalPendingAction,
  subjectiveProposalPendingProposalId,
}: {
  readonly messages: readonly ChatMessage[];
  readonly message: ChatMessage;
  readonly onApplySubjectiveProposal: (proposalId: string) => void;
  readonly onClose: () => void;
  readonly onRejectSubjectiveProposal: (proposalId: string) => void;
  readonly subjectiveProposalError: UserFacingError | null;
  readonly subjectiveProposalPendingAction: SubjectiveProposalReviewAction | null;
  readonly subjectiveProposalPendingProposalId: string | null;
}): JSX.Element {
  const mechanics = getStoryMechanicsDebug(message);
  const agentic = getStoryAgenticDebug(message);
  const characterAgents = getStoryCharacterAgentsDebug(message);
  const choiceGeneration = getStoryChoiceGenerationDebug(message);
  const narrativeQuality = getStoryNarrativeQualityDebug(message);
  const narrativeQualitySummary = getStoryNarrativeQualitySummary(messages);
  const subjectiveProposals = getStorySubjectiveProposalsDebug(message);
  const turnV2 = getStoryTurnV2Debug(message);
  const sections = buildStoryDebugSections({
    agentic,
    characterAgents,
    choiceGeneration,
    narrativeQuality,
    narrativeQualitySummary,
    sceneState: mechanics,
    subjectiveProposals,
    turnV2,
  });
  const titleId = 'story-debug-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader closeLabel="Закрыть" onClose={onClose} title="Детали хода" titleId={titleId} />
        <ModalBody>
          <div className={styles.debugList}>
            {sections.map((section) => (
              <Fragment key={section.id}>
                <DebugSection section={section}>
                  {section.id === 'subjective-proposals' && subjectiveProposals ? (
                    <SubjectiveProposalsDebugBlock
                      onApply={onApplySubjectiveProposal}
                      onReject={onRejectSubjectiveProposal}
                      reviewError={subjectiveProposalError?.message ?? null}
                      reviewPendingAction={subjectiveProposalPendingAction}
                      reviewPendingProposalId={subjectiveProposalPendingProposalId}
                      value={subjectiveProposals}
                    />
                  ) : section.id === 'character-agents' && characterAgents ? (
                    <>
                      <CharacterAgentIntentDebugBlock value={characterAgents} />
                      <DebugSectionRawBlock section={section} />
                    </>
                  ) : (
                    <DebugSectionRawBlock section={section} />
                  )}
                </DebugSection>
                {section.id === 'character-agents' && characterAgents ? (
                  <CharacterAgentPsycheSignalsDebugBlock value={characterAgents} />
                ) : null}
              </Fragment>
            ))}
            <section aria-labelledby="story-debug-section-gm" className={styles.debugSection}>
              <div className={styles.debugSectionHeader}>
                <h3 className={styles.debugSectionTitle} id="story-debug-section-gm">
                  GM-панель (правка состояния)
                </h3>
              </div>
              <StoryGmPanel projectId={message.projectId} sessionId={message.sessionId} />
            </section>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose} variant="secondary">
            <X aria-hidden="true" size={16} />
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function DebugSection({
  children,
  section,
}: {
  readonly children: ReactNode;
  readonly section: StoryDebugSection;
}): JSX.Element {
  const titleId = `story-debug-section-${section.id}`;

  return (
    <section aria-labelledby={titleId} className={styles.debugSection}>
      <div className={styles.debugSectionHeader}>
        <h3 className={styles.debugSectionTitle} id={titleId}>
          {section.title}
        </h3>
        {section.summaryRows.length > 0 ? (
          <ul className={styles.debugSummaryList}>
            {section.summaryRows.map((row) => (
              <li className={styles.debugSummaryItem} key={row}>
                {row}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function DebugSectionRawBlock({
  section,
}: {
  readonly section: StoryDebugSection;
}): JSX.Element | null {
  if (section.emptyText) {
    return <Badge tone="info">{section.emptyText}</Badge>;
  }

  if (section.rawLabel && 'rawValue' in section) {
    return <DebugRow label={section.rawLabel} value={section.rawValue} />;
  }

  return null;
}

function CharacterAgentIntentDebugBlock({
  value,
}: {
  readonly value: StoryCharacterAgentsDebug;
}): JSX.Element | null {
  const rows = buildStoryCharacterAgentDebugRows(value);

  if (rows.length === 0) {
    return null;
  }

  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>characterAgentIntents</span>
      <div className={styles.characterAgentIntentList}>
        {rows.map((row) => (
          <div className={styles.characterAgentIntentItem} key={row.id}>
            <span className={styles.characterAgentIntentTitle}>{row.identity}</span>
            <span className={styles.characterAgentIntentMeta}>status: {row.status}</span>
            {row.intent ? <span>intent: {row.intent}</span> : null}
            {row.speech ? <span>speech: {row.speech}</span> : null}
            {row.action ? <span>action: {row.action}</span> : null}
            {row.feeling ? <span>feeling: {row.feeling}</span> : null}
            {row.noticed ? <span>noticed: {row.noticed}</span> : null}
            {row.imageIntent ? <span>image: {row.imageIntent}</span> : null}
            <span className={styles.characterAgentIntentMeta}>
              psyche signals: {row.psycheSignalCount}
            </span>
            {row.error ? (
              <span className={styles.characterAgentIntentMeta}>{row.error}</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function CharacterAgentPsycheSignalsDebugBlock({
  value,
}: {
  readonly value: StoryCharacterAgentsDebug;
}): JSX.Element | null {
  const rows = value.runs.flatMap((run) =>
    readCharacterAgentDebugPsycheSignals(run).map((signal, index) => ({
      actorLabel: run.sanitizedIntent?.displayName || run.displayName || run.refSlug || run.runId,
      key: `${run.runId}:${index}`,
      signal,
    })),
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>characterAgentPsycheSignals</span>
      <div className={styles.characterAgentPsycheList}>
        {rows.map((row) => (
          <div className={styles.characterAgentPsycheItem} key={row.key}>
            <span className={styles.characterAgentPsycheMeta}>actor: {row.actorLabel}</span>
            <span className={styles.characterAgentPsycheMeta}>
              signal: {row.signal.kind} / {row.signal.stateKey}
            </span>
            <span>summary: {row.signal.summary}</span>
            <span className={styles.characterAgentPsycheMeta}>
              target {row.signal.targetEntityId ?? 'self'} / confidence{' '}
              {formatDebugNumber(row.signal.confidence)}
              {row.signal.band === null ? '' : ` / band ${row.signal.band}`}
            </span>
            {row.signal.rationale ? (
              <span className={styles.characterAgentPsycheMeta}>{row.signal.rationale}</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function SubjectiveProposalsDebugBlock({
  onApply,
  onReject,
  reviewError,
  reviewPendingAction,
  reviewPendingProposalId,
  value,
}: {
  readonly onApply: (proposalId: string) => void;
  readonly onReject: (proposalId: string) => void;
  readonly reviewError: string | null;
  readonly reviewPendingAction: SubjectiveProposalReviewAction | null;
  readonly reviewPendingProposalId: string | null;
  readonly value: StorySubjectiveProposalsDebug;
}): JSX.Element {
  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>subjectiveProposals</span>
      <div className={styles.subjectiveProposalList}>
        <div className={styles.subjectiveProposalHeader}>
          <span>{value.status}</span>
          <span>{value.items.length}</span>
        </div>
        {value.items.map((item) => {
          const isReviewPending = reviewPendingProposalId === item.id;
          const isAnyReviewPending = reviewPendingProposalId !== null;
          const isApplying = isReviewPending && reviewPendingAction === 'apply';
          const isRejecting = isReviewPending && reviewPendingAction === 'reject';

          return (
            <div className={styles.subjectiveProposalItem} key={item.id}>
              <span className={styles.subjectiveProposalMeta}>
                {item.id} / {item.status} / {item.kind}
              </span>
              <span className={styles.subjectiveProposalMeta}>source: {item.source}</span>
              <span>{item.summary}</span>
              <span className={styles.subjectiveProposalMeta}>
                {item.holderEntityId}
                {item.targetEntityId === null ? '' : ` -> ${item.targetEntityId}`} / confidence{' '}
                {formatDebugNumber(item.confidence)}
              </span>
              {item.rationale ? (
                <span className={styles.subjectiveProposalMeta}>{item.rationale}</span>
              ) : null}
              {item.status === 'pending' ? (
                <div className={styles.subjectiveProposalActions}>
                  <Button
                    disabled={isAnyReviewPending}
                    onClick={() => onApply(item.id)}
                    variant="secondary"
                  >
                    <CheckCircle2 aria-hidden="true" size={16} />
                    {isApplying ? 'Применяю...' : 'Применить'}
                  </Button>
                  <Button
                    disabled={isAnyReviewPending}
                    onClick={() => onReject(item.id)}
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
        {value.error ? <span className={styles.subjectiveProposalMeta}>{value.error}</span> : null}
        <pre className={styles.debugValue}>{formatDebugValue(value)}</pre>
      </div>
    </div>
  );
}

function DebugRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: unknown;
}): JSX.Element {
  return (
    <div className={styles.debugRow}>
      <span className={styles.debugKey}>{label}</span>
      <pre className={styles.debugValue}>{formatDebugValue(value)}</pre>
    </div>
  );
}
