import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, SessionRow, StoryStateSnapshotRow } from '@main/db/schema';
import {
  createInitialStoryMechanicsState,
  storyMechanicsStateSchema,
  type StoryMechanicsState,
} from '@shared/story-state';
import { validatePreparedStoryScene } from './story-runtime-context';

export type StoryRuntimeStateContext = {
  readonly projectSettings: ReturnType<typeof validatePreparedStoryScene>['projectSettings'];
  readonly sceneSetup: ReturnType<typeof validatePreparedStoryScene>['sceneSetup'];
};

export async function loadOrCreateCurrentStoryStateSnapshot(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly stateContext: StoryRuntimeStateContext;
}): Promise<StoryStateSnapshotRow> {
  const currentSnapshot = await input.repositories.storyState.getCurrentSnapshot({
    projectId: input.project.id,
    sessionId: input.session.id,
  });

  if (currentSnapshot !== null) {
    return currentSnapshot;
  }

  return input.repositories.storyState.getOrCreateInitialSnapshot({
    projectId: input.project.id,
    sessionId: input.session.id,
    projectSettings: input.stateContext.projectSettings,
    sceneSetup: input.stateContext.sceneSetup,
  });
}

export async function loadCurrentOrInitialStoryStatePreview(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly stateContext: StoryRuntimeStateContext;
}): Promise<StoryMechanicsState> {
  const currentSnapshot = await input.repositories.storyState.getCurrentSnapshot({
    projectId: input.project.id,
    sessionId: input.session.id,
  });

  if (currentSnapshot !== null) {
    return storyMechanicsStateSchema.parse(currentSnapshot.state_json);
  }

  return createInitialStoryMechanicsState({
    projectSettings: input.stateContext.projectSettings,
    sceneSetup: input.stateContext.sceneSetup,
  });
}
