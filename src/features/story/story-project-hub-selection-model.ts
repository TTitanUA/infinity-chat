export type StoryHubSelectionStage = 'review' | 'selecting';

type StoryHubStageState = {
  readonly stage: string;
};

type StoryHubSelectableState = StoryHubStageState & {
  readonly selectedIds: readonly string[];
};

type StoryHubSelectableCandidate = {
  readonly id: string;
};

type StoryHubSelectableProfile = {
  readonly candidateId: string;
};

type StoryHubCandidateSelectionState<TCandidate extends StoryHubSelectableCandidate> = {
  readonly candidates: readonly TCandidate[];
  readonly selectedIds: readonly string[];
};

type StoryHubProfileSelectionState<TProfile extends StoryHubSelectableProfile> = {
  readonly profiles: readonly TProfile[];
  readonly selectedIds: readonly string[];
};

export function getStoryHubSelectedCandidates<TCandidate extends StoryHubSelectableCandidate>(
  candidates: readonly TCandidate[],
  selectedIds: readonly string[],
): readonly TCandidate[] {
  return selectById(candidates, selectedIds, (candidate) => candidate.id);
}

export function getStoryHubSelectedPipelineCandidates<
  TCandidate extends StoryHubSelectableCandidate,
>(state: StoryHubCandidateSelectionState<TCandidate>): readonly TCandidate[] {
  return getStoryHubSelectedCandidates(state.candidates, state.selectedIds);
}

export function getStoryHubSelectedProfiles<TProfile extends StoryHubSelectableProfile>(
  profiles: readonly TProfile[],
  selectedIds: readonly string[],
): readonly TProfile[] {
  return selectById(profiles, selectedIds, (profile) => profile.candidateId);
}

export function getStoryHubSelectedPipelineProfiles<TProfile extends StoryHubSelectableProfile>(
  state: StoryHubProfileSelectionState<TProfile>,
): readonly TProfile[] {
  return getStoryHubSelectedProfiles(state.profiles, state.selectedIds);
}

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

function selectById<TItem>(
  items: readonly TItem[],
  selectedIds: readonly string[],
  getId: (item: TItem) => string,
): readonly TItem[] {
  const selectedIdSet = new Set(selectedIds);

  return items.filter((item) => selectedIdSet.has(getId(item)));
}
