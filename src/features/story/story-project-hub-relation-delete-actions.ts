import type { IpcRequest } from '@shared/ipc';
import {
  removeStoryHubMapRelation,
  type StoryMapLoadState,
} from './story-project-hub-map-state';

export type StoryHubRelationDeleteStatus = 'deleting' | 'error' | 'idle';

type StoryHubRelationDeleteTarget = {
  readonly id: string;
};
type StoryHubRelationDeleteActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubRelationDeleteTargetSetter = (relationId: string | null) => void;
type StoryHubRelationDeleteStatusSetter = (status: StoryHubRelationDeleteStatus) => void;
type StoryHubRelationDeleteErrorSetter = (message: string) => void;
type StoryHubRelationDeleteActionStatusSetter = (
  status: StoryHubRelationDeleteActionStatus,
) => void;
type StoryHubMapLoadStateSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;

export function requestStoryHubRelationDelete({
  relationId,
  setRelationDeleteErrorMessage,
  setRelationDeleteStatus,
  setRelationDeleteTargetId,
}: {
  readonly relationId: string;
  readonly setRelationDeleteErrorMessage: StoryHubRelationDeleteErrorSetter;
  readonly setRelationDeleteStatus: StoryHubRelationDeleteStatusSetter;
  readonly setRelationDeleteTargetId: StoryHubRelationDeleteTargetSetter;
}): void {
  setRelationDeleteTargetId(relationId);
  setRelationDeleteStatus('idle');
  setRelationDeleteErrorMessage('');
}

export function cancelStoryHubRelationDelete({
  relationDeleteStatus,
  setRelationDeleteErrorMessage,
  setRelationDeleteStatus,
  setRelationDeleteTargetId,
}: {
  readonly relationDeleteStatus: StoryHubRelationDeleteStatus;
  readonly setRelationDeleteErrorMessage: StoryHubRelationDeleteErrorSetter;
  readonly setRelationDeleteStatus: StoryHubRelationDeleteStatusSetter;
  readonly setRelationDeleteTargetId: StoryHubRelationDeleteTargetSetter;
}): void {
  if (relationDeleteStatus === 'deleting') {
    return;
  }

  setRelationDeleteTargetId(null);
  setRelationDeleteStatus('idle');
  setRelationDeleteErrorMessage('');
}

export async function confirmStoryHubRelationDelete({
  archiveRelation,
  projectId,
  relationDeleteStatus,
  relationDeleteTarget,
  setActionStatus,
  setMapLoadState,
  setRelationDeleteErrorMessage,
  setRelationDeleteStatus,
  setRelationDeleteTargetId,
}: {
  readonly archiveRelation: (input: IpcRequest<'storyCodex:archiveRelation'>) => Promise<unknown>;
  readonly projectId: string;
  readonly relationDeleteStatus: StoryHubRelationDeleteStatus;
  readonly relationDeleteTarget: StoryHubRelationDeleteTarget | null;
  readonly setActionStatus: StoryHubRelationDeleteActionStatusSetter;
  readonly setMapLoadState: StoryHubMapLoadStateSetter;
  readonly setRelationDeleteErrorMessage: StoryHubRelationDeleteErrorSetter;
  readonly setRelationDeleteStatus: StoryHubRelationDeleteStatusSetter;
  readonly setRelationDeleteTargetId: StoryHubRelationDeleteTargetSetter;
}): Promise<void> {
  if (relationDeleteTarget === null || relationDeleteStatus === 'deleting') {
    return;
  }

  setRelationDeleteStatus('deleting');
  setRelationDeleteErrorMessage('');

  try {
    await archiveRelation({
      id: relationDeleteTarget.id,
      projectId,
    });
    setMapLoadState((current) => removeStoryHubMapRelation(current, relationDeleteTarget.id));
    setRelationDeleteTargetId(null);
    setRelationDeleteStatus('idle');
    setActionStatus({
      message: 'Связь удалена.',
      tone: 'success',
    });
  } catch (error) {
    setRelationDeleteStatus('error');
    setRelationDeleteErrorMessage(getRelationDeleteErrorMessage(error));
  }
}

function getRelationDeleteErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось удалить связь.';
}
