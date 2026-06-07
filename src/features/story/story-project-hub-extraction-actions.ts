import {
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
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
type StoryHubExtractionProfileSelectionState<TProfile extends { readonly candidateId: string }> = {
  readonly profiles: readonly TProfile[];
  readonly selectedIds: readonly string[];
};
type StoryHubExtractionPipelineStateSetter<TItem> = (
  state: StoryHubExtractionSelectionErrorState<TItem>,
) => void;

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
