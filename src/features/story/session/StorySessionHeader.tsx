import type { JSX } from 'react';
import type { SceneLengthSignals } from '../story-session-model';
import styles from '../StorySessionScreen.module.css';
import { StorySessionLengthIndicator } from './StorySessionTranscript';
import { StorySessionToolsSurface } from './StorySessionToolsSurface';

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
  readonly onSceneCheckpointsOpen: () => void;
  readonly onSubjectiveProposalInboxOpen: () => void;
  readonly pendingCompletionReviewAvailable: boolean;
  readonly sceneCheckpointActionLabel: string;
  readonly sceneCheckpointReviewCount: number;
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
  onSceneCheckpointsOpen,
  onSubjectiveProposalInboxOpen,
  pendingCompletionReviewAvailable,
  sceneCheckpointActionLabel,
  sceneCheckpointReviewCount,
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
      <StorySessionToolsSurface
        canCompleteScene={canCompleteScene}
        completionActionDisabled={completionActionDisabled}
        contextActionDisabled={contextActionDisabled}
        contextActionLabel={contextActionLabel}
        isRoleActionDisabled={isRoleActionDisabled}
        onCompleteScene={onCompleteScene}
        onContextOpen={onContextOpen}
        onOpenCodex={onOpenCodex}
        onOpenCompletionReview={onOpenCompletionReview}
        onRoleOpen={onRoleOpen}
        onSceneCheckpointsOpen={onSceneCheckpointsOpen}
        onSubjectiveProposalInboxOpen={onSubjectiveProposalInboxOpen}
        pendingCompletionReviewAvailable={pendingCompletionReviewAvailable}
        sceneCheckpointActionLabel={sceneCheckpointActionLabel}
        sceneCheckpointReviewCount={sceneCheckpointReviewCount}
        pendingSubjectiveProposalActionLabel={pendingSubjectiveProposalActionLabel}
        pendingSubjectiveProposalCount={pendingSubjectiveProposalCount}
        playerRoleLabel={playerRoleLabel}
      />
    </header>
  );
}
