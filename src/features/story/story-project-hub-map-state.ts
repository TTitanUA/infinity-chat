import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubSession,
} from './story-project-hub-map-model';

export type StoryMapLoadState = {
  readonly entities: readonly StoryCodexEntity[];
  readonly relations: readonly StoryCodexRelation[];
  readonly sessions: readonly StoryHubSession[];
  readonly status: 'error' | 'loaded' | 'loading';
};

export function prependStoryHubMapEntities(
  current: StoryMapLoadState,
  entities: readonly StoryCodexEntity[],
): StoryMapLoadState {
  return {
    ...current,
    entities: [...entities, ...current.entities],
    status: 'loaded',
  };
}

export function prependStoryHubMapRelations(
  current: StoryMapLoadState,
  relations: readonly StoryCodexRelation[],
): StoryMapLoadState {
  return {
    ...current,
    relations: [...relations, ...current.relations],
    status: 'loaded',
  };
}
