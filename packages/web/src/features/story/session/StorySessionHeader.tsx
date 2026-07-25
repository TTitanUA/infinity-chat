import { ArrowLeft } from 'lucide-react';
import type { JSX } from 'react';
import { IconButton } from '@shared/ui';
import type { SceneLengthSignals } from '../story-session-model';
import styles from '../StorySessionScreen.module.css';
import { StorySessionLengthIndicator } from './StorySessionTranscript';
import { StorySessionToolsSurface } from './StorySessionToolsSurface';

export type StorySessionHeaderProps = {
  readonly canCompleteScene: boolean;
  readonly completionActionDisabled: boolean;
  readonly completionReviewAvailable: boolean;
  readonly contextActionDisabled: boolean;
  readonly contextActionLabel: string;
  readonly isDirectionActionDisabled: boolean;
  readonly isModelActionDisabled: boolean;
  readonly isNpcSamplingActionDisabled: boolean;
  readonly isResetSceneActionDisabled: boolean;
  readonly isRoleActionDisabled: boolean;
  readonly isSceneControlActionDisabled: boolean;
  readonly lengthSignals: SceneLengthSignals;
  readonly modelActionLabel: string;
  readonly onBackToProject?: (() => void) | undefined;
  readonly onCompleteScene: () => void;
  readonly onContextOpen: () => void;
  readonly onDirectionOpen: () => void;
  readonly onModelOpen: () => void;
  readonly onNpcSamplingOpen: () => void;
  readonly onOpenCodex: () => void;
  readonly onOpenCompletionReview: () => void;
  readonly onResetSceneOpen: () => void;
  readonly onRoleOpen: () => void;
  readonly onSceneCheckpointsOpen: () => void;
  readonly onSceneControlOpen: () => void;
  readonly onSubjectiveProposalInboxOpen: () => void;
  readonly pendingCompletionReviewAvailable: boolean;
  readonly sceneCheckpointActionLabel: string;
  readonly sceneCheckpointReviewCount: number;
  readonly pendingSubjectiveProposalActionLabel: string;
  readonly pendingSubjectiveProposalCount: number;
  readonly playerRoleLabel: string;
  readonly sceneDirectionLabel: string;
  readonly sessionPhase: string;
  readonly title: string;
};

export function StorySessionHeader({
  canCompleteScene,
  completionActionDisabled,
  contextActionDisabled,
  contextActionLabel,
  isDirectionActionDisabled,
  isModelActionDisabled,
  isNpcSamplingActionDisabled,
  isResetSceneActionDisabled,
  isRoleActionDisabled,
  isSceneControlActionDisabled,
  lengthSignals,
  modelActionLabel,
  onBackToProject,
  onCompleteScene,
  onContextOpen,
  onDirectionOpen,
  onModelOpen,
  onNpcSamplingOpen,
  onOpenCodex,
  onOpenCompletionReview,
  onResetSceneOpen,
  onRoleOpen,
  onSceneCheckpointsOpen,
  onSceneControlOpen,
  onSubjectiveProposalInboxOpen,
  pendingCompletionReviewAvailable,
  sceneCheckpointActionLabel,
  sceneCheckpointReviewCount,
  pendingSubjectiveProposalActionLabel,
  pendingSubjectiveProposalCount,
  playerRoleLabel,
  sceneDirectionLabel,
  sessionPhase,
  title,
  completionReviewAvailable,
}: StorySessionHeaderProps): JSX.Element {
  return (
    <header className={styles.header}>
      <div className={styles.headerLead}>
        {onBackToProject ? (
          <IconButton
            className={styles.headerBackButton}
            label="Назад к проекту"
            onClick={onBackToProject}
          >
            <ArrowLeft aria-hidden="true" size={17} />
          </IconButton>
        ) : null}
        <div className={styles.titleBlock} data-testid="story-session-title-block">
          <h1 className={styles.title} id="story-session-title">
            {title}
          </h1>
          <p className={styles.subtitle}>
            {sessionPhase === 'completed'
              ? 'Сцена завершена'
              : sessionPhase === 'completing'
                ? 'Идёт сбор итогов'
                : 'Сцена активна'}
          </p>
          <StorySessionLengthIndicator signals={lengthSignals} />
        </div>
      </div>
      <StorySessionToolsSurface
        canCompleteScene={canCompleteScene}
        completionActionDisabled={completionActionDisabled}
        completionReviewAvailable={completionReviewAvailable}
        contextActionDisabled={contextActionDisabled}
        contextActionLabel={contextActionLabel}
        isDirectionActionDisabled={isDirectionActionDisabled}
        isModelActionDisabled={isModelActionDisabled}
        isNpcSamplingActionDisabled={isNpcSamplingActionDisabled}
        isResetSceneActionDisabled={isResetSceneActionDisabled}
        isRoleActionDisabled={isRoleActionDisabled}
        isSceneControlActionDisabled={isSceneControlActionDisabled}
        modelActionLabel={modelActionLabel}
        onCompleteScene={onCompleteScene}
        onContextOpen={onContextOpen}
        onDirectionOpen={onDirectionOpen}
        onModelOpen={onModelOpen}
        onNpcSamplingOpen={onNpcSamplingOpen}
        onOpenCodex={onOpenCodex}
        onOpenCompletionReview={onOpenCompletionReview}
        onResetSceneOpen={onResetSceneOpen}
        onRoleOpen={onRoleOpen}
        onSceneCheckpointsOpen={onSceneCheckpointsOpen}
        onSceneControlOpen={onSceneControlOpen}
        onSubjectiveProposalInboxOpen={onSubjectiveProposalInboxOpen}
        pendingCompletionReviewAvailable={pendingCompletionReviewAvailable}
        sceneCheckpointActionLabel={sceneCheckpointActionLabel}
        sceneCheckpointReviewCount={sceneCheckpointReviewCount}
        pendingSubjectiveProposalActionLabel={pendingSubjectiveProposalActionLabel}
        pendingSubjectiveProposalCount={pendingSubjectiveProposalCount}
        playerRoleLabel={playerRoleLabel}
        sceneDirectionLabel={sceneDirectionLabel}
      />
    </header>
  );
}
