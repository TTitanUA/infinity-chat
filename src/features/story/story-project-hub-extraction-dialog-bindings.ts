import type { StoryExtractionRunConfig } from './story-extraction-run-config';
import { createStoryHubExtractionCloseHandler } from './story-project-hub-extraction-actions';
import type { StoryHubLayerExtractionHandlerSet } from './story-project-hub-layer-extraction-handler-set';
import type { StoryHubRelationExtractionHandlers } from './story-project-hub-relation-extraction-handlers';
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
  readonly onRunConfigChange: (patch: Partial<StoryExtractionRunConfig>) => void;
  readonly onStart: () => void;
  readonly runConfig: StoryExtractionRunConfig;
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
  readonly onRunConfigChange: (patch: Partial<StoryExtractionRunConfig>) => void;
  readonly onStart: () => void;
  readonly runConfig: StoryExtractionRunConfig;
  readonly state: TState | null;
};

type CharacterDialogBindingInput =
  StoryProjectHubExtractionDialogBindingInput<CharacterExtractionPipelineState>;
type RelationDialogBindingInput =
  StoryProjectHubExtractionDialogBindingInput<RelationExtractionPipelineState>;
type CharacterDialogStateInput = Omit<
  CharacterDialogBindingInput,
  'onContinue' | 'onCreateSelected' | 'onStart'
>;
type RelationDialogStateInput = Omit<
  RelationDialogBindingInput,
  'onContinue' | 'onCreateSelected' | 'onStart'
>;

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

export function createStoryProjectHubExtractionDialogBindingsFromHandlerSets({
  canon,
  character,
  group,
  layerHandlers,
  location,
  relation,
  relationHandlers,
  storyline,
}: {
  readonly canon: CharacterDialogStateInput;
  readonly character: CharacterDialogStateInput;
  readonly group: CharacterDialogStateInput;
  readonly layerHandlers: StoryHubLayerExtractionHandlerSet;
  readonly location: CharacterDialogStateInput;
  readonly relation: RelationDialogStateInput;
  readonly relationHandlers: StoryHubRelationExtractionHandlers;
  readonly storyline: CharacterDialogStateInput;
}): StoryProjectHubExtractionDialogBindings {
  return createStoryProjectHubExtractionDialogBindings({
    canon: {
      ...canon,
      onContinue: () => void layerHandlers.canon.continueExtraction(),
      onCreateSelected: () => void layerHandlers.canon.createSelectedProfiles(),
      onStart: () => void layerHandlers.canon.startExtraction(),
    },
    character: {
      ...character,
      onContinue: () => void layerHandlers.characters.continueExtraction(),
      onCreateSelected: () => void layerHandlers.characters.createSelectedProfiles(),
      onStart: () => void layerHandlers.characters.startExtraction(),
    },
    group: {
      ...group,
      onContinue: () => void layerHandlers.groups.continueExtraction(),
      onCreateSelected: () => void layerHandlers.groups.createSelectedProfiles(),
      onStart: () => void layerHandlers.groups.startExtraction(),
    },
    location: {
      ...location,
      onContinue: () => void layerHandlers.locations.continueExtraction(),
      onCreateSelected: () => void layerHandlers.locations.createSelectedProfiles(),
      onStart: () => void layerHandlers.locations.startExtraction(),
    },
    relation: {
      ...relation,
      onContinue: () => void relationHandlers.continueExtraction(),
      onCreateSelected: () => void relationHandlers.createSelectedProfiles(),
      onStart: () => void relationHandlers.startExtraction(),
    },
    storyline: {
      ...storyline,
      onContinue: () => void layerHandlers.storylines.continueExtraction(),
      onCreateSelected: () => void layerHandlers.storylines.createSelectedProfiles(),
      onStart: () => void layerHandlers.storylines.startExtraction(),
    },
  });
}

function createExtractionDialogBinding<TState extends ExtractionPipelineState>({
  isBusy,
  onContinue,
  onCreateSelected,
  onRunConfigChange,
  onStart,
  runConfig,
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
    onRunConfigChange,
    onStart,
    runConfig,
    state,
  };
}
