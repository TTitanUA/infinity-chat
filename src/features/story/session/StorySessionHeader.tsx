import { BookOpen, Brain, CheckCircle2, UserRound } from 'lucide-react';
import type { JSX } from 'react';
import { Badge, Button } from '@shared/ui';
import type { SceneLengthSignals } from '../story-session-model';
import styles from '../StorySessionScreen.module.css';
import { StorySessionLengthIndicator } from './StorySessionTranscript';

export type StorySessionHeaderProps = {
  readonly canCompleteScene: boolean;
  readonly completionActionDisabled: boolean;
  readonly contextActionDisabled: boolean;
  readonly contextActionLabel: string;
  readonly isRoleActionDisabled: boolean;
  readonly lengthSignals: SceneLengthSignals;
  readonly onCompleteScene: () => void;
  readonly onContextOpen: () => void;
  readonly onOpenCodex: () => void;
  readonly onOpenCompletionReview: () => void;
  readonly onRoleOpen: () => void;
  readonly onSubjectiveProposalInboxOpen: () => void;
  readonly pendingCompletionReviewAvailable: boolean;
  readonly pendingSubjectiveProposalActionLabel: string;
  readonly pendingSubjectiveProposalCount: number;
  readonly playerRoleLabel: string;
  readonly sessionPhase: string;
  readonly title: string;
};

export function StorySessionHeader({
  canCompleteScene,
  completionActionDisabled,
  contextActionDisabled,
  contextActionLabel,
  isRoleActionDisabled,
  lengthSignals,
  onCompleteScene,
  onContextOpen,
  onOpenCodex,
  onOpenCompletionReview,
  onRoleOpen,
  onSubjectiveProposalInboxOpen,
  pendingCompletionReviewAvailable,
  pendingSubjectiveProposalActionLabel,
  pendingSubjectiveProposalCount,
  playerRoleLabel,
  sessionPhase,
  title,
}: StorySessionHeaderProps): JSX.Element {
  return (
    <header className={styles.header}>
      <div className={styles.titleBlock} data-testid="story-session-title-block">
        <h1 className={styles.title} id="story-session-title">
          {title}
        </h1>
        <p className={styles.subtitle}>
          {sessionPhase === 'completed' ? 'Сцена завершена' : 'Сцена активна'}
        </p>
        <StorySessionLengthIndicator signals={lengthSignals} />
      </div>
      <div className={styles.headerActions}>
        <Button disabled={contextActionDisabled} onClick={onContextOpen} variant="secondary">
          {contextActionLabel}
        </Button>
        <Button disabled={isRoleActionDisabled} onClick={onRoleOpen} variant="secondary">
          <UserRound aria-hidden="true" size={16} />
          Роль: {playerRoleLabel}
        </Button>
        <Button onClick={onOpenCodex} variant="secondary">
          <BookOpen aria-hidden="true" size={16} />
          Открыть кодекс
        </Button>
        <Button
          aria-label={pendingSubjectiveProposalActionLabel}
          onClick={onSubjectiveProposalInboxOpen}
          variant="secondary"
        >
          <Brain aria-hidden="true" size={16} />
          Ревью психики
          <Badge className={styles.subjectiveInboxCount} tone="info">
            {pendingSubjectiveProposalCount}
          </Badge>
        </Button>
        {canCompleteScene ? (
          <Button disabled={completionActionDisabled} onClick={onCompleteScene} variant="secondary">
            <CheckCircle2 aria-hidden="true" size={16} />
            Завершить сцену
          </Button>
        ) : pendingCompletionReviewAvailable ? (
          <Button
            disabled={completionActionDisabled}
            onClick={onOpenCompletionReview}
            variant="secondary"
          >
            <CheckCircle2 aria-hidden="true" size={16} />
            Открыть завершение
          </Button>
        ) : null}
      </div>
    </header>
  );
}
