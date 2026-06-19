import { describe, expect, it, vi } from 'vitest';

import { createDefaultStoryExtractionRunConfig } from '@features/story/story-extraction-run-config';
import {
  createStoryProjectHubExtractionDialogBindings,
  createStoryProjectHubExtractionDialogBindingsFromHandlerSets,
} from '@features/story/story-project-hub-extraction-dialog-bindings';
import type { StoryHubLayerExtractionHandlerSet } from '@features/story/story-project-hub-layer-extraction-handler-set';
import type { StoryHubRelationExtractionHandlers } from '@features/story/story-project-hub-relation-extraction-handlers';
import type {
  CharacterExtractionPipelineState,
  RelationExtractionPipelineState,
} from '@features/story/story-project-hub-ui';

const characterState: CharacterExtractionPipelineState = {
  message: 'Ищу персонажей.',
  stage: 'finding',
};

const relationState: RelationExtractionPipelineState = {
  message: 'Ищу связи.',
  stage: 'finding',
};

function createCharacterInput(state: CharacterExtractionPipelineState | null = null) {
  return {
    isBusy: true,
    onContinue: vi.fn(),
    onCreateSelected: vi.fn(),
    onRunConfigChange: vi.fn(),
    onStart: vi.fn(),
    runConfig: createDefaultStoryExtractionRunConfig(),
    setIsBusy: vi.fn(),
    setPipeline: vi.fn(),
    state,
  };
}

function createRelationInput(state: RelationExtractionPipelineState | null = null) {
  return {
    isBusy: false,
    onContinue: vi.fn(),
    onCreateSelected: vi.fn(),
    onRunConfigChange: vi.fn(),
    onStart: vi.fn(),
    runConfig: createDefaultStoryExtractionRunConfig(),
    setIsBusy: vi.fn(),
    setPipeline: vi.fn(),
    state,
  };
}

describe('createStoryProjectHubExtractionDialogBindings', () => {
  it('maps extraction dialog state and wraps close reset handlers for every scope', () => {
    const character = createCharacterInput(characterState);
    const canon = createCharacterInput();
    const group = createCharacterInput();
    const location = createCharacterInput();
    const relation = createRelationInput(relationState);
    const storyline = createCharacterInput();

    const bindings = createStoryProjectHubExtractionDialogBindings({
      canon,
      character,
      group,
      location,
      relation,
      storyline,
    });

    expect(bindings.character.state).toBe(characterState);
    expect(bindings.character.isBusy).toBe(true);
    expect(bindings.relation.state).toBe(relationState);
    expect(bindings.relation.isBusy).toBe(false);

    bindings.canon.onContinue();
    bindings.storyline.onCreateSelected();

    expect(canon.onContinue).toHaveBeenCalledTimes(1);
    expect(storyline.onCreateSelected).toHaveBeenCalledTimes(1);

    bindings.character.onCandidateSelectionChange('candidate-1', false);
    bindings.relation.onProfileSelectionChange('relation-2', false);

    const candidateUpdater = character.setPipeline.mock.calls[0]?.[0] as
      | ((state: unknown) => unknown)
      | undefined;
    const profileUpdater = relation.setPipeline.mock.calls[0]?.[0] as
      | ((state: unknown) => unknown)
      | undefined;

    expect(
      candidateUpdater?.({
        candidates: [{ id: 'candidate-1' }, { id: 'candidate-2' }],
        selectedIds: ['candidate-1', 'candidate-2'],
        stage: 'selecting',
      }),
    ).toEqual({
      candidates: [{ id: 'candidate-1' }, { id: 'candidate-2' }],
      selectedIds: ['candidate-2'],
      stage: 'selecting',
    });
    expect(
      profileUpdater?.({
        profiles: [{ candidateId: 'relation-1' }, { candidateId: 'relation-2' }],
        selectedIds: ['relation-1', 'relation-2'],
        stage: 'review',
      }),
    ).toEqual({
      profiles: [{ candidateId: 'relation-1' }, { candidateId: 'relation-2' }],
      selectedIds: ['relation-1'],
      stage: 'review',
    });

    bindings.character.onClose();
    bindings.relation.onClose();

    expect(character.setPipeline).toHaveBeenCalledWith(null);
    expect(character.setIsBusy).toHaveBeenCalledWith(false);
    expect(relation.setPipeline).toHaveBeenCalledWith(null);
    expect(relation.setIsBusy).toHaveBeenCalledWith(false);
  });
});

describe('createStoryProjectHubExtractionDialogBindingsFromHandlerSets', () => {
  it('maps layer and relation handler sets into dialog callbacks while preserving reset helpers', () => {
    const layerHandlers = createLayerHandlerSet();
    const relationHandlers = createRelationHandlers();
    const character = createDialogStateInput(characterState);
    const canon = createDialogStateInput();
    const group = createDialogStateInput();
    const location = createDialogStateInput();
    const relation = createDialogStateInput(relationState);
    const storyline = createDialogStateInput();

    const bindings = createStoryProjectHubExtractionDialogBindingsFromHandlerSets({
      canon,
      character,
      group,
      layerHandlers,
      location,
      relation,
      relationHandlers,
      storyline,
    });

    for (const { binding, handlers } of [
      { binding: bindings.canon, handlers: layerHandlers.canon },
      { binding: bindings.character, handlers: layerHandlers.characters },
      { binding: bindings.group, handlers: layerHandlers.groups },
      { binding: bindings.location, handlers: layerHandlers.locations },
      { binding: bindings.storyline, handlers: layerHandlers.storylines },
    ]) {
      vi.clearAllMocks();
      binding.onContinue();
      expect(handlers.continueExtraction).toHaveBeenCalledTimes(1);

      vi.clearAllMocks();
      binding.onCreateSelected();
      expect(handlers.createSelectedProfiles).toHaveBeenCalledTimes(1);

      vi.clearAllMocks();
      binding.onStart();
      expect(handlers.startExtraction).toHaveBeenCalledTimes(1);
    }

    vi.clearAllMocks();
    bindings.relation.onContinue();
    expect(relationHandlers.continueExtraction).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    bindings.relation.onCreateSelected();
    expect(relationHandlers.createSelectedProfiles).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    bindings.relation.onStart();
    expect(relationHandlers.startExtraction).toHaveBeenCalledTimes(1);

    bindings.character.onClose();
    bindings.relation.onCandidateSelectionChange('relation-candidate-1', false);

    expect(character.setPipeline).toHaveBeenCalledWith(null);
    expect(character.setIsBusy).toHaveBeenCalledWith(false);
    expect(relation.setPipeline).toHaveBeenCalledWith(expect.any(Function));
  });
});

function createDialogStateInput<
  TState extends CharacterExtractionPipelineState | RelationExtractionPipelineState,
>(state: TState | null = null) {
  return {
    isBusy: state !== null,
    onRunConfigChange: vi.fn(),
    runConfig: createDefaultStoryExtractionRunConfig(),
    setIsBusy: vi.fn(),
    setPipeline: vi.fn(),
    state,
  };
}

function createLayerHandlerSet(): StoryHubLayerExtractionHandlerSet {
  return {
    canon: createLayerHandlers(),
    characters: createLayerHandlers(),
    groups: createLayerHandlers(),
    locations: createLayerHandlers(),
    storylines: createLayerHandlers(),
  };
}

function createLayerHandlers() {
  return {
    continueExtraction: vi.fn(async () => undefined),
    createSelectedProfiles: vi.fn(async () => undefined),
    openConfig: vi.fn(),
    startExtraction: vi.fn(async () => undefined),
  };
}

function createRelationHandlers(): StoryHubRelationExtractionHandlers {
  return {
    continueExtraction: vi.fn(async () => undefined),
    createSelectedProfiles: vi.fn(async () => undefined),
    openConfig: vi.fn(),
    startExtraction: vi.fn(async () => undefined),
  };
}
