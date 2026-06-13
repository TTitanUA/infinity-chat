import type { IpcResponse } from '@shared/ipc';

export type StorySceneCheckpoint = IpcResponse<'storySceneCheckpoints:list'>[number];

const statusLabels: Record<StorySceneCheckpoint['metadata']['reviewStatus'], string> = {
  approved: 'Принято',
  edited: 'Исправлено',
  error: 'Ошибка',
  excluded: 'Исключено',
  pending: 'Ожидает',
};

export function formatSceneCheckpointStatusLabel(
  status: StorySceneCheckpoint['metadata']['reviewStatus'],
): string {
  return statusLabels[status];
}

export function getSceneCheckpointReviewCount(
  checkpoints: readonly StorySceneCheckpoint[],
): number {
  return checkpoints.filter(
    (checkpoint) =>
      !checkpoint.metadata.excludedFromCompletion &&
      ['pending', 'edited', 'error'].includes(checkpoint.metadata.reviewStatus),
  ).length;
}

export function formatSceneCheckpointRangeLabel(checkpoint: StorySceneCheckpoint): string {
  const turnStart = checkpoint.metadata.turnStart;
  const turnEnd = checkpoint.metadata.turnEnd;

  if (turnStart !== undefined && turnEnd !== undefined) {
    return turnStart === turnEnd ? `Ход ${turnStart}` : `Ходы ${turnStart}-${turnEnd}`;
  }

  return 'Фрагмент сцены';
}
