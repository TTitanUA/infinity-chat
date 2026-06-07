import {
  createStoryHubErrorPipelineState,
  createStoryHubExpandingPipelineState,
  createStoryHubFindingPipelineState,
  createStoryHubReviewPipelineState,
  createStoryHubSelectingPipelineState,
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  type StoryHubExpandingPipelineState,
  type StoryHubReviewPipelineState,
  type StoryHubSelectingPipelineState,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';

type StoryHubExtractionPipelineResetter = (state: null) => void;
type StoryHubExtractionBusyResetter = (isBusy: false) => void;
type StoryHubExtractionSelectionErrorState<TItem> = Extract<
  StoryHubSelectionGate<TItem>,
  { readonly status: 'empty' }
>['state'];
type StoryHubExtractionCandidateSelectionState<TCandidate extends { readonly id: string }> = {
  readonly candidates: readonly TCandidate[];
  readonly selectedIds: readonly string[];
};
type StoryHubExtractionActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubExtractionActionStatusSetter = (status: StoryHubExtractionActionStatus) => void;
type StoryHubExtractionNullableActionStatusSetter = (
  status: StoryHubExtractionActionStatus | null,
) => void;
type StoryHubExtractionCandidateResult<TCandidate extends { readonly id: string }> =
  | {
      readonly candidates: readonly TCandidate[];
      readonly status: 'candidates';
    }
  | {
      readonly message: string;
      readonly status: 'empty';
    };
type StoryHubExtractionExpansionCandidate = {
  readonly id: string;
  readonly label?: string;
};
type StoryHubExtractionExpansionState<TCandidate extends StoryHubExtractionExpansionCandidate> = {
  readonly candidates: readonly TCandidate[];
  readonly selectedIds: readonly string[];
};
type StoryHubExtractionProgressCandidate = StoryHubExtractionExpansionCandidate & {
  readonly label: string;
};
type StoryHubExtractionProgress<TCandidate extends StoryHubExtractionProgressCandidate> = {
  readonly candidate: TCandidate;
  readonly done: number;
  readonly total: number;
};
type StoryHubExtractionCandidateDiscoveryStartInput = {
  readonly draftMarkdown: string;
  readonly emptyDraftMessage: string;
  readonly findingMessage: string;
  readonly setActionStatus: StoryHubExtractionNullableActionStatusSetter;
  readonly setIsBusy: StoryHubExtractionBusyStarter;
  readonly setPipeline: StoryHubExtractionFindingPipelineSetter;
};
type StoryHubExtractionProfileSelectionState<TProfile extends { readonly candidateId: string }> = {
  readonly profiles: readonly TProfile[];
  readonly selectedIds: readonly string[];
};
type StoryHubExtractionProfile = {
  readonly candidateId: string;
};
type StoryHubExtractionExpansionResult<TProfile extends StoryHubExtractionProfile> =
  | {
      readonly message: string;
      readonly status: 'empty';
    }
  | {
      readonly profiles: readonly TProfile[];
      readonly status: 'profiles';
    };
type StoryHubExtractionPipelineStateSetter<TItem> = (
  state: StoryHubExtractionSelectionErrorState<TItem>,
) => void;
type StoryHubExtractionFindingPipelineSetter = (
  state: ReturnType<typeof createStoryHubFindingPipelineState>,
) => void;
type StoryHubExtractionCandidatePipelineSetter<TCandidate extends { readonly id: string }> = (
  state:
    | StoryHubExtractionSelectionErrorState<TCandidate>
    | StoryHubSelectingPipelineState<TCandidate>,
) => void;
type StoryHubExtractionReviewPipelineSetter<TProfile extends StoryHubExtractionProfile> = (
  state: StoryHubExtractionSelectionErrorState<TProfile> | StoryHubReviewPipelineState<TProfile>,
) => void;
type StoryHubExtractionPipelineExpansionSetter<
  TCandidate extends StoryHubExtractionExpansionCandidate,
> = (state: StoryHubExpandingPipelineState<TCandidate>) => void;
type StoryHubExtractionCandidateExpansionSetter<
  TCandidate extends StoryHubExtractionExpansionCandidate,
> = (
  state:
    | StoryHubExtractionSelectionErrorState<TCandidate>
    | StoryHubExpandingPipelineState<TCandidate>,
) => void;
type StoryHubExtractionBusyStarter = (isBusy: true) => void;
type StoryHubExtractionBusySetter =
  & StoryHubExtractionBusyResetter
  & StoryHubExtractionBusyStarter;

export function createStoryHubExtractionCloseHandler(
  setPipeline: StoryHubExtractionPipelineResetter,
  setIsBusy: StoryHubExtractionBusyResetter,
): () => void {
  return (): void => {
    setPipeline(null);
    setIsBusy(false);
  };
}

export function resolveStoryHubExtractionSelectionGate<TItem>(
  selectionGate: StoryHubSelectionGate<TItem>,
  setPipeline: StoryHubExtractionPipelineStateSetter<TItem>,
  setIsBusy: StoryHubExtractionBusyResetter,
): readonly TItem[] | null {
  if (selectionGate.status === 'empty') {
    setPipeline(selectionGate.state);
    setIsBusy(false);
    return null;
  }

  return selectionGate.items;
}

export function getStoryHubExtractionSelectedCandidates<TCandidate extends { readonly id: string }>(
  state: StoryHubExtractionCandidateSelectionState<TCandidate>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionPipelineStateSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyResetter,
): readonly TCandidate[] | null {
  return resolveStoryHubExtractionSelectionGate(
    getStoryHubCandidateSelectionGate(state, emptyMessage),
    setPipeline,
    setIsBusy,
  );
}

export function getStoryHubExtractionSelectedProfiles<
  TProfile extends { readonly candidateId: string },
>(
  state: StoryHubExtractionProfileSelectionState<TProfile>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionPipelineStateSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter,
): readonly TProfile[] | null {
  return resolveStoryHubExtractionSelectionGate(
    getStoryHubProfileSelectionGate(state, emptyMessage),
    setPipeline,
    setIsBusy,
  );
}

export function startStoryHubExtractionProfilePersistence<
  TProfile extends { readonly candidateId: string },
>(
  state: StoryHubExtractionProfileSelectionState<TProfile>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionPipelineStateSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusySetter,
): readonly TProfile[] | null {
  const selectedProfiles = getStoryHubExtractionSelectedProfiles(
    state,
    emptyMessage,
    setPipeline,
    setIsBusy,
  );

  if (selectedProfiles === null) {
    return null;
  }

  setIsBusy(true);
  return selectedProfiles;
}

export function applyStoryHubExtractionProfilePersistenceResult(
  successMessage: string,
  setPipeline: StoryHubExtractionPipelineResetter,
  setActionStatus: StoryHubExtractionActionStatusSetter,
): void {
  setPipeline(null);
  setActionStatus({ message: successMessage, tone: 'success' });
}

export function applyStoryHubExtractionProfilePersistenceFailure<
  TProfile extends StoryHubExtractionProfile,
>(
  message: string,
  setPipeline: StoryHubExtractionReviewPipelineSetter<TProfile>,
): void {
  setPipeline(createStoryHubErrorPipelineState(message));
}

export function startStoryHubExtractionCandidateDiscovery({
  draftMarkdown,
  emptyDraftMessage,
  findingMessage,
  setActionStatus,
  setIsBusy,
  setPipeline,
}: StoryHubExtractionCandidateDiscoveryStartInput): boolean {
  if (draftMarkdown.trim().length === 0) {
    setActionStatus({ message: emptyDraftMessage, tone: 'warning' });
    return false;
  }

  setIsBusy(true);
  setActionStatus(null);
  setPipeline(createStoryHubFindingPipelineState(findingMessage));
  return true;
}

export function startStoryHubExtractionExpansion<
  TCandidate extends StoryHubExtractionExpansionCandidate,
>(
  state: StoryHubExtractionExpansionState<TCandidate>,
  selectedCandidates: readonly TCandidate[],
  setPipeline: StoryHubExtractionPipelineExpansionSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyStarter,
): void {
  setIsBusy(true);
  setPipeline(
    createStoryHubExpandingPipelineState(state, {
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      total: selectedCandidates.length,
    }),
  );
}

export function startStoryHubExtractionCandidateExpansion<
  TCandidate extends StoryHubExtractionExpansionCandidate,
>(
  state: StoryHubExtractionCandidateSelectionState<TCandidate>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionCandidateExpansionSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusySetter,
): readonly TCandidate[] | null {
  const selectedCandidates = getStoryHubExtractionSelectedCandidates(
    state,
    emptyMessage,
    setPipeline,
    setIsBusy,
  );

  if (selectedCandidates === null) {
    return null;
  }

  startStoryHubExtractionExpansion(state, selectedCandidates, setPipeline, setIsBusy);
  return selectedCandidates;
}

export function createStoryHubExtractionProgressHandler<
  TCandidate extends StoryHubExtractionProgressCandidate,
>(
  state: StoryHubExtractionExpansionState<TCandidate>,
  setPipeline: StoryHubExtractionPipelineExpansionSetter<TCandidate>,
): (progress: StoryHubExtractionProgress<TCandidate>) => void {
  return ({ candidate, done, total }): void => {
    setPipeline(
      createStoryHubExpandingPipelineState(state, {
        currentLabel: candidate.label,
        done,
        total,
      }),
    );
  };
}

export function applyStoryHubExtractionExpansionResult<
  TProfile extends StoryHubExtractionProfile,
>(
  result: StoryHubExtractionExpansionResult<TProfile>,
  setPipeline: StoryHubExtractionReviewPipelineSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter,
): void {
  if (result.status === 'empty') {
    setPipeline(createStoryHubErrorPipelineState(result.message));
    setIsBusy(false);
    return;
  }

  setPipeline(createStoryHubReviewPipelineState(result.profiles));
  setIsBusy(false);
}

export function applyStoryHubExtractionExpansionFailure<TProfile extends StoryHubExtractionProfile>(
  message: string,
  setPipeline: StoryHubExtractionReviewPipelineSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter,
): void {
  setPipeline(createStoryHubErrorPipelineState(message));
  setIsBusy(false);
}

export function createStoryHubExtractionFindingHandler(
  setPipeline: StoryHubExtractionFindingPipelineSetter,
): (message: string) => void {
  return (message): void => {
    setPipeline(createStoryHubFindingPipelineState(message));
  };
}

export function applyStoryHubExtractionCandidateResult<
  TCandidate extends { readonly id: string },
>(
  result: StoryHubExtractionCandidateResult<TCandidate>,
  setPipeline: StoryHubExtractionCandidatePipelineSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyResetter,
  setActionStatus: StoryHubExtractionActionStatusSetter,
): void {
  if (result.status === 'empty') {
    setActionStatus({ message: result.message, tone: 'warning' });
    setPipeline(createStoryHubErrorPipelineState(result.message));
    setIsBusy(false);
    return;
  }

  setPipeline(createStoryHubSelectingPipelineState(result.candidates));
  setIsBusy(false);
}

export function applyStoryHubExtractionCandidateFailure<
  TCandidate extends { readonly id: string },
>(
  actionMessage: string,
  pipelineMessage: string,
  setPipeline: StoryHubExtractionCandidatePipelineSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyResetter,
  setActionStatus: StoryHubExtractionActionStatusSetter,
): void {
  setActionStatus({ message: actionMessage, tone: 'danger' });
  setPipeline(createStoryHubErrorPipelineState(pipelineMessage));
  setIsBusy(false);
}
