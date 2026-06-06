import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { StoryHubRelationProfile } from './story-project-hub-relation-profile-runner';

export type StoryHubRelationProfileCreator = (
  input: IpcRequest<'storyCodex:createRelation'>,
) => Promise<IpcResponse<'storyCodex:createRelation'>>;

export type StoryHubRelationProfilePersistenceInput = {
  readonly createRelation: StoryHubRelationProfileCreator;
  readonly profiles: readonly StoryHubRelationProfile[];
  readonly projectId: string;
};

export type StoryHubRelationProfilePersistenceResult = {
  readonly createdRelations: readonly IpcResponse<'storyCodex:createRelation'>[];
  readonly successMessage: string;
};

export async function persistStoryHubRelationProfiles({
  createRelation,
  profiles,
  projectId,
}: StoryHubRelationProfilePersistenceInput): Promise<StoryHubRelationProfilePersistenceResult> {
  const createdRelations = await Promise.all(
    profiles.map((profile) =>
      createRelation({
        attributes: profile.attributes,
        projectId,
        relationType: profile.relationType,
        sourceEntityId: profile.sourceEntityId,
        strength: profile.strength,
        targetEntityId: profile.targetEntityId,
        visibility: 'assistant-visible',
      }),
    ),
  );

  return {
    createdRelations,
    successMessage: `Создано связей: ${createdRelations.length}`,
  };
}
