import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { StoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import type { StoryHubLayerProfile } from './story-project-hub-layer-profile-runner';

export type StoryHubLayerProfileEntityCreator = (
  input: IpcRequest<'storyCodex:createEntity'>,
) => Promise<IpcResponse<'storyCodex:createEntity'>>;

export type StoryHubLayerProfilePersistenceInput = {
  readonly config: StoryHubLayerExtractionConfig;
  readonly createEntity: StoryHubLayerProfileEntityCreator;
  readonly profiles: readonly StoryHubLayerProfile[];
  readonly projectId: string;
};

export type StoryHubLayerProfilePersistenceResult = {
  readonly createdEntities: readonly IpcResponse<'storyCodex:createEntity'>[];
  readonly successMessage: string;
};

export async function persistStoryHubLayerProfiles({
  config,
  createEntity,
  profiles,
  projectId,
}: StoryHubLayerProfilePersistenceInput): Promise<StoryHubLayerProfilePersistenceResult> {
  const createdEntities = await Promise.all(
    profiles.map((profile) =>
      createEntity({
        attributes: profile.attributes,
        kindId: config.profileKindId,
        label: profile.label,
        projectId,
        summary: profile.summary,
        visibility: 'assistant-visible',
      }),
    ),
  );

  return {
    createdEntities,
    successMessage: config.persistSuccessMessage(createdEntities.length),
  };
}
