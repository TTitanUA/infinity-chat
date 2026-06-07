import { createStoryHubExtractionCloseHandler } from './story-project-hub-extraction-actions';
import type {
  CharacterExtractionPipelineState,
  RelationExtractionPipelineState,
} from './story-project-hub-ui';

type ExtractionPipelineResetter = (state: null) => void;
type ExtractionBusyResetter = (isBusy: false) => void;

type StoryProjectHubExtractionDialogBindingInput<TState> = {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly setIsBusy: ExtractionBusyResetter;
  readonly setPipeline: ExtractionPipelineResetter;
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

function createExtractionDialogBinding<TState>({
  isBusy,
  onCandidateSelectionChange,
  onContinue,
  onCreateSelected,
  onProfileSelectionChange,
  setIsBusy,
  setPipeline,
  state,
}: StoryProjectHubExtractionDialogBindingInput<TState>): StoryProjectHubExtractionDialogBinding<TState> {
  return {
    isBusy,
    onCandidateSelectionChange,
    onClose: createStoryHubExtractionCloseHandler(setPipeline, setIsBusy),
    onContinue,
    onCreateSelected,
    onProfileSelectionChange,
    state,
  };
}
