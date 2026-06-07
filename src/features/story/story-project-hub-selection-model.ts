export type StoryHubSelectionStage = 'review' | 'selecting';

type StoryHubStageState = {
  readonly stage: string;
};

type StoryHubSelectableState = StoryHubStageState & {
  readonly selectedIds: readonly string[];
};

export type StoryHubSelectableCandidate = {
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

type StoryHubSelectionErrorState = {
  readonly message: string;
  readonly stage: 'error';
};

type StoryHubFindingPipelineState = {
  readonly message: string;
  readonly stage: 'finding';
};
type StoryHubExtractionSelectionSetter<TState extends StoryHubStageState | null> = (
  updater: (current: TState) => TState,
) => void;

export type StoryHubExtractionSelectionHandlers = {
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
};

export type StoryHubSelectingPipelineState<TCandidate extends StoryHubSelectableCandidate> = {
  readonly candidates: readonly TCandidate[];
  readonly selectedIds: readonly string[];
  readonly stage: 'selecting';
};

export type StoryHubReviewPipelineState<TProfile extends StoryHubSelectableProfile> = {
  readonly profiles: readonly TProfile[];
  readonly selectedIds: readonly string[];
  readonly stage: 'review';
};

type StoryHubExtractionProgress = {
  readonly currentLabel: string;
  readonly done: number;
  readonly total: number;
};

export type StoryHubExpandingPipelineState<TCandidate extends StoryHubSelectableCandidate> = {
  readonly candidates: readonly TCandidate[];
  readonly currentLabel: string;
  readonly done: number;
  readonly selectedIds: readonly string[];
  readonly stage: 'expanding';
  readonly total: number;
};

export type StoryHubSelectionGate<TItem> =
  | {
      readonly items: readonly TItem[];
      readonly status: 'ready';
    }
  | {
      readonly state: StoryHubSelectionErrorState;
      readonly status: 'empty';
    };

export function createStoryHubFindingPipelineState(message: string): StoryHubFindingPipelineState {
  return {
    message,
    stage: 'finding',
  };
}

export function createStoryHubErrorPipelineState(message: string): StoryHubSelectionErrorState {
  return {
    message,
    stage: 'error',
  };
}

export function createStoryHubSelectingPipelineState<
  TCandidate extends StoryHubSelectableCandidate,
>(candidates: readonly TCandidate[]): StoryHubSelectingPipelineState<TCandidate> {
  return {
    candidates,
    selectedIds: candidates.map((candidate) => candidate.id),
    stage: 'selecting',
  };
}

export function createStoryHubReviewPipelineState<TProfile extends StoryHubSelectableProfile>(
  profiles: readonly TProfile[],
): StoryHubReviewPipelineState<TProfile> {
  return {
    profiles,
    selectedIds: profiles.map((profile) => profile.candidateId),
    stage: 'review',
  };
}

export function createStoryHubExpandingPipelineState<
  TCandidate extends StoryHubSelectableCandidate,
>(
  state: StoryHubCandidateSelectionState<TCandidate>,
  progress: StoryHubExtractionProgress,
): StoryHubExpandingPipelineState<TCandidate> {
  return {
    candidates: state.candidates,
    currentLabel: progress.currentLabel,
    done: progress.done,
    selectedIds: state.selectedIds,
    stage: 'expanding',
    total: progress.total,
  };
}

export function getStoryHubSelectedCandidates<TCandidate extends StoryHubSelectableCandidate>(
  candidates: readonly TCandidate[],
  selectedIds: readonly string[],
): readonly TCandidate[] {
  return selectById(candidates, selectedIds, (candidate) => candidate.id);
}

export function getStoryHubCandidateSelectionGate<TCandidate extends StoryHubSelectableCandidate>(
  state: StoryHubCandidateSelectionState<TCandidate>,
  emptyMessage: string,
): StoryHubSelectionGate<TCandidate> {
  return createSelectionGate(getStoryHubSelectedPipelineCandidates(state), emptyMessage);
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

export function getStoryHubProfileSelectionGate<TProfile extends StoryHubSelectableProfile>(
  state: StoryHubProfileSelectionState<TProfile>,
  emptyMessage: string,
): StoryHubSelectionGate<TProfile> {
  return createSelectionGate(getStoryHubSelectedPipelineProfiles(state), emptyMessage);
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

export function createStoryHubExtractionSelectionUpdater(
  expectedStage: StoryHubSelectionStage,
  id: string,
  selected: boolean,
): <TState extends StoryHubStageState | null>(current: TState) => TState {
  return <TState extends StoryHubStageState | null>(current: TState): TState =>
    updateStoryHubExtractionSelection(current, expectedStage, id, selected);
}

export function createStoryHubExtractionSelectionHandlers<TState extends StoryHubStageState | null>(
  setPipeline: StoryHubExtractionSelectionSetter<TState>,
): StoryHubExtractionSelectionHandlers {
  return {
    onCandidateSelectionChange: (candidateId, selected): void => {
      setPipeline(createStoryHubExtractionSelectionUpdater('selecting', candidateId, selected));
    },
    onProfileSelectionChange: (candidateId, selected): void => {
      setPipeline(createStoryHubExtractionSelectionUpdater('review', candidateId, selected));
    },
  };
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

function createSelectionGate<TItem>(
  items: readonly TItem[],
  emptyMessage: string,
): StoryHubSelectionGate<TItem> {
  if (items.length > 0) {
    return {
      items,
      status: 'ready',
    };
  }

  return {
    state: createStoryHubErrorPipelineState(emptyMessage),
    status: 'empty',
  };
}

function selectById<TItem>(
  items: readonly TItem[],
  selectedIds: readonly string[],
  getId: (item: TItem) => string,
): readonly TItem[] {
  const selectedIdSet = new Set(selectedIds);

  return items.filter((item) => selectedIdSet.has(getId(item)));
}
