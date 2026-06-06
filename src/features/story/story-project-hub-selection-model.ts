export type StoryHubSelectionStage = 'review' | 'selecting';

type StoryHubStageState = {
  readonly stage: string;
};

type StoryHubSelectableState = StoryHubStageState & {
  readonly selectedIds: readonly string[];
};

export function updateStoryHubSelectedIds(
  currentIds: readonly string[],
  id: string,
  selected: boolean,
): readonly string[] {
  if (selected) {
    return currentIds.includes(id) ? currentIds : [...currentIds, id];
  }

  return currentIds.filter((currentId) => currentId !== id);
}

export function updateStoryHubExtractionSelection<TState extends StoryHubStageState | null>(
  current: TState,
  expectedStage: StoryHubSelectionStage,
  id: string,
  selected: boolean,
): TState {
  if (current === null || current.stage !== expectedStage || !hasSelectedIds(current)) {
    return current;
  }

  return {
    ...current,
    selectedIds: updateStoryHubSelectedIds(current.selectedIds, id, selected),
  } as TState;
}

function hasSelectedIds(state: StoryHubStageState): state is StoryHubSelectableState {
  return 'selectedIds' in state && Array.isArray(state.selectedIds);
}
