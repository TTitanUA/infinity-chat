import {
  BookOpen,
  Brain,
  CheckCircle2,
  Cpu,
  FileText,
  Gauge,
  RotateCcw,
  ScrollText,
  SlidersHorizontal,
  UserCog,
  UserRound,
} from 'lucide-react';
import type { JSX } from 'react';
import { Badge, Button, IconButton, Toolbar } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';

export type StorySessionToolsSurfaceProps = {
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
  readonly modelActionLabel: string;
  readonly onCompleteScene: () => void;
  readonly onContextOpen: () => void;
  readonly onDirectionOpen: () => void;
  readonly onModelOpen: () => void;
  readonly onNpcSamplingOpen: () => void;
  readonly onOpenCodex: () => void;
  readonly onSceneControlOpen: () => void;
  readonly onOpenCompletionReview: () => void;
  readonly onResetSceneOpen: () => void;
  readonly onRoleOpen: () => void;
  readonly onSceneCheckpointsOpen: () => void;
  readonly onSubjectiveProposalInboxOpen: () => void;
  readonly pendingCompletionReviewAvailable: boolean;
  readonly sceneCheckpointActionLabel: string;
  readonly sceneCheckpointReviewCount: number;
  readonly pendingSubjectiveProposalActionLabel: string;
  readonly pendingSubjectiveProposalCount: number;
  readonly playerRoleLabel: string;
  readonly sceneDirectionLabel: string;
};

export function StorySessionToolsSurface({
  canCompleteScene,
  completionActionDisabled,
  completionReviewAvailable,
  contextActionDisabled,
  contextActionLabel,
  isDirectionActionDisabled,
  isModelActionDisabled,
  isNpcSamplingActionDisabled,
  isResetSceneActionDisabled,
  isRoleActionDisabled,
  isSceneControlActionDisabled,
  modelActionLabel,
  onCompleteScene,
  onContextOpen,
  onDirectionOpen,
  onModelOpen,
  onNpcSamplingOpen,
  onOpenCodex,
  onSceneControlOpen,
  onOpenCompletionReview,
  onResetSceneOpen,
  onRoleOpen,
  onSceneCheckpointsOpen,
  onSubjectiveProposalInboxOpen,
  pendingCompletionReviewAvailable,
  sceneCheckpointActionLabel,
  sceneCheckpointReviewCount,
  pendingSubjectiveProposalActionLabel,
  pendingSubjectiveProposalCount,
  playerRoleLabel,
  sceneDirectionLabel,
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
  ) : completionReviewAvailable ? (
    <Button
      className={styles.headerCompletionAction}
      disabled={completionActionDisabled}
      onClick={onOpenCompletionReview}
      variant="secondary"
    >
      <ScrollText aria-hidden="true" size={16} />
      Итог сцены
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
      <IconButton
        className={styles.headerToolButton}
        disabled={isNpcSamplingActionDisabled}
        label="Настройки генерации НПС и рассказчика"
        onClick={onNpcSamplingOpen}
      >
        <SlidersHorizontal aria-hidden="true" size={16} />
      </IconButton>
      <IconButton
        className={styles.headerToolButton}
        disabled={isSceneControlActionDisabled}
        label="Пульт сцены: присутствие, инициатива, состояние и память"
        onClick={onSceneControlOpen}
      >
        <UserCog aria-hidden="true" size={16} />
      </IconButton>
      <IconButton
        className={styles.headerToolButton}
        disabled={isDirectionActionDisabled}
        label={`Тон и темп: ${sceneDirectionLabel}`}
        onClick={onDirectionOpen}
      >
        <Gauge aria-hidden="true" size={16} />
      </IconButton>
      <IconButton
        className={styles.headerToolButton}
        disabled={isModelActionDisabled}
        label={`Модель проекта: ${modelActionLabel}`}
        onClick={onModelOpen}
      >
        <Cpu aria-hidden="true" size={16} />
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
      <IconButton
        className={styles.headerToolButton}
        disabled={isResetSceneActionDisabled}
        label="Откатить сцену к подготовке"
        onClick={onResetSceneOpen}
      >
        <RotateCcw aria-hidden="true" size={16} />
      </IconButton>
      {completionAction}
    </Toolbar>
  );
}
