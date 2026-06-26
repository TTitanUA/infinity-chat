import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { StoryHubRelationProfile } from './story-project-hub-relation-profile-runner';

export type StoryHubRelationProfileCreator = (
  input: IpcRequest<'storyCodex:createRelation'>,
) => Promise<IpcResponse<'storyCodex:createRelation'>>;

export type StoryHubRelationPerspectiveAuthor = (
  input: IpcRequest<'storyCodex:authorRelationPerspective'>,
) => Promise<IpcResponse<'storyCodex:authorRelationPerspective'>>;

export type StoryHubRelationProfilePersistenceInput = {
  readonly authorPerspective?: StoryHubRelationPerspectiveAuthor;
  readonly createRelation: StoryHubRelationProfileCreator;
  readonly profiles: readonly StoryHubRelationProfile[];
  readonly projectId: string;
};

export type StoryHubRelationProfilePersistenceResult = {
  readonly createdRelations: readonly IpcResponse<'storyCodex:createRelation'>[];
  readonly successMessage: string;
};

export async function persistStoryHubRelationProfiles({
  authorPerspective,
  createRelation,
  profiles,
  projectId,
}: StoryHubRelationProfilePersistenceInput): Promise<StoryHubRelationProfilePersistenceResult> {
  const createdRelations = await Promise.all(
    profiles.map(async (profile) => {
      const created = await createRelation({
        attributes: profile.attributes,
        projectId,
        reachJson: profile.secret ? { all: false, holders: [] } : { all: true, holders: [] },
        relationType: profile.relationType,
        sourceEntityId: profile.sourceEntityId,
        targetEntityId: profile.targetEntityId,
      });

      // Seed each side's durable L2 attitude (holder→target) when the extractor proposed one.
      if (authorPerspective !== undefined) {
        await persistRelationPerspectives({ authorPerspective, profile, projectId });
      }

      return created;
    }),
  );

  return {
    createdRelations,
    successMessage: `Создано связей: ${createdRelations.length}`,
  };
}

async function persistRelationPerspectives({
  authorPerspective,
  profile,
  projectId,
}: {
  readonly authorPerspective: StoryHubRelationPerspectiveAuthor;
  readonly profile: StoryHubRelationProfile;
  readonly projectId: string;
}): Promise<void> {
  const writes: Array<Promise<unknown>> = [];

  if (profile.sourcePerspective !== null && profile.sourcePerspective.summary.length > 0) {
    writes.push(
      authorPerspective({
        projectId,
        holderEntityId: profile.sourceEntityId,
        targetEntityId: profile.targetEntityId,
        summary: profile.sourcePerspective.summary,
        band: profile.sourcePerspective.band,
      }),
    );
  }

  if (profile.targetPerspective !== null && profile.targetPerspective.summary.length > 0) {
    writes.push(
      authorPerspective({
        projectId,
        holderEntityId: profile.targetEntityId,
        targetEntityId: profile.sourceEntityId,
        summary: profile.targetPerspective.summary,
        band: profile.targetPerspective.band,
      }),
    );
  }

  await Promise.all(writes);
}
