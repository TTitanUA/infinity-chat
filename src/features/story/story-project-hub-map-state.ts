import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubMemoryItem,
  StoryHubSession,
} from './story-project-hub-map-model';

export type StoryMapLoadState = {
  readonly entities: readonly StoryCodexEntity[];
  readonly memoryItems: readonly StoryHubMemoryItem[];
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

export function prependStoryHubMapEntity(
  current: StoryMapLoadState,
  entity: StoryCodexEntity,
): StoryMapLoadState {
  return prependStoryHubMapEntities(current, [entity]);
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

export function prependStoryHubMapSession(
  current: StoryMapLoadState,
  session: StoryHubSession,
): StoryMapLoadState {
  return {
    ...current,
    sessions: [session, ...current.sessions],
    status: 'loaded',
  };
}

export function removeStoryHubMapRelation(
  current: StoryMapLoadState,
  relationId: string,
): StoryMapLoadState {
  return {
    ...current,
    relations: current.relations.filter((relation) => relation.id !== relationId),
    status: 'loaded',
  };
}

export function updateStoryHubMapMemoryItem(
  current: StoryMapLoadState,
  item: StoryHubMemoryItem,
): StoryMapLoadState {
  return {
    ...current,
    memoryItems: current.memoryItems.map((existing) =>
      existing.id === item.id ? item : existing,
    ),
    status: 'loaded',
  };
}

export function removeStoryHubMapMemoryItem(
  current: StoryMapLoadState,
  memoryItemId: string,
): StoryMapLoadState {
  return {
    ...current,
    memoryItems: current.memoryItems.filter((item) => item.id !== memoryItemId),
    status: 'loaded',
  };
}
