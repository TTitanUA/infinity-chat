import type { Repositories } from '@main/db/repositories';
import type { StoryCanonSemanticIndexer } from './story-canon-semantic-indexer';

export type StoryCanonSemanticReindexResult = {
  readonly projectId: string;
  readonly entityRows: number;
  readonly eventRows: number;
  readonly skipped: boolean;
};

export type StoryCanonSemanticReindexer = {
  readonly reindexProject: (projectId: string) => Promise<StoryCanonSemanticReindexResult>;
};

export type StoryCanonSemanticReindexerDependencies = {
  readonly repositories: Pick<Repositories, 'projects' | 'storyCodex'>;
  readonly storyCanonSemanticIndexer: Pick<
    StoryCanonSemanticIndexer,
    'upsertEntity' | 'upsertEvent'
  >;
};

export function createStoryCanonSemanticReindexer(
  dependencies: StoryCanonSemanticReindexerDependencies,
): StoryCanonSemanticReindexer {
  return {
    async reindexProject(projectId) {
      const result = await dependencies.repositories.projects.withProjectIndexingLock(
        projectId,
        async () => {
          const [entities, events] = await Promise.all([
            dependencies.repositories.storyCodex.listEntities({
              projectId,
              includeArchived: true,
            }),
            dependencies.repositories.storyCodex.listEvents({
              projectId,
              includeArchived: true,
            }),
          ]);

          for (const entity of entities) {
            await dependencies.storyCanonSemanticIndexer.upsertEntity(entity);
          }

          for (const event of events) {
            await dependencies.storyCanonSemanticIndexer.upsertEvent(event);
          }

          return {
            projectId,
            entityRows: entities.length,
            eventRows: events.length,
            skipped: false,
          };
        },
      );

      return (
        result ?? {
          projectId,
          entityRows: 0,
          eventRows: 0,
          skipped: true,
        }
      );
    },
  };
}
