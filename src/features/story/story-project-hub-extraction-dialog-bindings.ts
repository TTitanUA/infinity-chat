import { createStoryHubExtractionCloseHandler } from './story-project-hub-extraction-actions';
import { createStoryHubExtractionSelectionHandlers } from './story-project-hub-selection-model';
import type {
  CharacterExtractionPipelineState,
  RelationExtractionPipelineState,
} from './story-project-hub-ui';

type ExtractionPipelineState = {
  readonly stage: string;
};
type ExtractionPipelineResetter = (state: null) => void;
type ExtractionPipelineUpdater<TState extends ExtractionPipelineState> = (
  current: TState | null,
) => TState | null;
type ExtractionPipelineSetter<TState extends ExtractionPipelineState> = ExtractionPipelineResetter &
  ((updater: ExtractionPipelineUpdater<TState>) => void);
type ExtractionBusyResetter = (isBusy: false) => void;

type StoryProjectHubExtractionDialogBindingInput<TState extends ExtractionPipelineState> = {
  readonly isBusy: boolean;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly setIsBusy: ExtractionBusyResetter;
  readonly setPipeline: ExtractionPipelineSetter<TState>;
  readonly state: TState | null;
};

type StoryProjectHubExtractionDialogBinding<TState> = {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: TState | null;
};

type CharacterDialogBindingInput =
  StoryProjectHubExtractionDialogBindingInput<CharacterExtractionPipelineState>;
type RelationDialogBindingInput =
  StoryProjectHubExtractionDialogBindingInput<RelationExtractionPipelineState>;

export type StoryProjectHubExtractionDialogBindings = {
  readonly canon: StoryProjectHubExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly character: StoryProjectHubExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly group: StoryProjectHubExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly location: StoryProjectHubExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly relation: StoryProjectHubExtractionDialogBinding<RelationExtractionPipelineState>;
  readonly storyline: StoryProjectHubExtractionDialogBinding<CharacterExtractionPipelineState>;
};

export function createStoryProjectHubExtractionDialogBindings({
  canon,
  character,
  group,
  location,
  relation,
  storyline,
}: {
  readonly canon: CharacterDialogBindingInput;
  readonly character: CharacterDialogBindingInput;
  readonly group: CharacterDialogBindingInput;
  readonly location: CharacterDialogBindingInput;
  readonly relation: RelationDialogBindingInput;
  readonly storyline: CharacterDialogBindingInput;
}): StoryProjectHubExtractionDialogBindings {
  return {
    canon: createExtractionDialogBinding(canon),
    character: createExtractionDialogBinding(character),
    group: createExtractionDialogBinding(group),
    location: createExtractionDialogBinding(location),
    relation: createExtractionDialogBinding(relation),
    storyline: createExtractionDialogBinding(storyline),
  };
}

function createExtractionDialogBinding<TState extends ExtractionPipelineState>({
  isBusy,
  onContinue,
  onCreateSelected,
  setIsBusy,
  setPipeline,
  state,
}: StoryProjectHubExtractionDialogBindingInput<TState>): StoryProjectHubExtractionDialogBinding<TState> {
  const selectionHandlers = createStoryHubExtractionSelectionHandlers<TState | null>(setPipeline);

  return {
    isBusy,
    onCandidateSelectionChange: selectionHandlers.onCandidateSelectionChange,
    onClose: createStoryHubExtractionCloseHandler(setPipeline, setIsBusy),
    onContinue,
    onCreateSelected,
    onProfileSelectionChange: selectionHandlers.onProfileSelectionChange,
    state,
  };
}
