import { BookOpen, Brain, CheckCircle2, FileText, ScrollText, UserRound } from 'lucide-react';
import type { JSX } from 'react';
import { Badge, Button, IconButton, Toolbar } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';

export type StorySessionToolsSurfaceProps = {
  readonly canCompleteScene: boolean;
  readonly completionActionDisabled: boolean;
  readonly contextActionDisabled: boolean;
  readonly contextActionLabel: string;
  readonly isRoleActionDisabled: boolean;
  readonly onCompleteScene: () => void;
  readonly onContextOpen: () => void;
  readonly onOpenCodex: () => void;
  readonly onOpenCompletionReview: () => void;
  readonly onRoleOpen: () => void;
  readonly onSceneCheckpointsOpen: () => void;
  readonly onSubjectiveProposalInboxOpen: () => void;
  readonly pendingCompletionReviewAvailable: boolean;
  readonly sceneCheckpointActionLabel: string;
  readonly sceneCheckpointReviewCount: number;
  readonly pendingSubjectiveProposalActionLabel: string;
  readonly pendingSubjectiveProposalCount: number;
  readonly playerRoleLabel: string;
};

export function StorySessionToolsSurface({
  canCompleteScene,
  completionActionDisabled,
  contextActionDisabled,
  contextActionLabel,
  isRoleActionDisabled,
  onCompleteScene,
  onContextOpen,
  onOpenCodex,
  onOpenCompletionReview,
  onRoleOpen,
  onSceneCheckpointsOpen,
  onSubjectiveProposalInboxOpen,
  pendingCompletionReviewAvailable,
  sceneCheckpointActionLabel,
  sceneCheckpointReviewCount,
  pendingSubjectiveProposalActionLabel,
  pendingSubjectiveProposalCount,
  playerRoleLabel,
}: StorySessionToolsSurfaceProps): JSX.Element {
  const completionAction = canCompleteScene ? (
    <Button
      className={styles.headerCompletionAction}
      disabled={completionActionDisabled}
      onClick={onCompleteScene}
      variant="secondary"
    >
      <CheckCircle2 aria-hidden="true" size={16} />
      Завершить сцену
    </Button>
  ) : pendingCompletionReviewAvailable ? (
    <Button
      className={styles.headerCompletionAction}
      disabled={completionActionDisabled}
      onClick={onOpenCompletionReview}
      variant="secondary"
    >
      <CheckCircle2 aria-hidden="true" size={16} />
      Открыть завершение
    </Button>
  ) : null;

  return (
    <Toolbar aria-label="Инструменты сцены" className={styles.headerTools}>
      <IconButton
        className={styles.headerToolButton}
        disabled={contextActionDisabled}
        label={contextActionLabel}
        onClick={onContextOpen}
      >
        <ScrollText aria-hidden="true" size={16} />
      </IconButton>
      <IconButton
        className={styles.headerToolButton}
        disabled={isRoleActionDisabled}
        label={`Роль: ${playerRoleLabel}`}
        onClick={onRoleOpen}
      >
        <UserRound aria-hidden="true" size={16} />
      </IconButton>
      <IconButton className={styles.headerToolButton} label="Открыть кодекс" onClick={onOpenCodex}>
        <BookOpen aria-hidden="true" size={16} />
      </IconButton>
      <IconButton
        className={styles.headerToolButton}
        label={sceneCheckpointActionLabel}
        onClick={onSceneCheckpointsOpen}
      >
        <FileText aria-hidden="true" size={16} />
        <Badge className={styles.sceneCheckpointCount} tone="info">
          {sceneCheckpointReviewCount}
        </Badge>
      </IconButton>
      <IconButton
        className={styles.headerToolButton}
        label={pendingSubjectiveProposalActionLabel}
        onClick={onSubjectiveProposalInboxOpen}
      >
        <Brain aria-hidden="true" size={16} />
        <Badge className={styles.subjectiveInboxCount} tone="info">
          {pendingSubjectiveProposalCount}
        </Badge>
      </IconButton>
      {completionAction}
    </Toolbar>
  );
}
