import { describe, expect, it, vi } from 'vitest';

import { createStoryProjectHubExtractionDialogBindings } from '@features/story/story-project-hub-extraction-dialog-bindings';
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
    onCandidateSelectionChange: vi.fn(),
    onContinue: vi.fn(),
    onCreateSelected: vi.fn(),
    onProfileSelectionChange: vi.fn(),
    setIsBusy: vi.fn(),
    setPipeline: vi.fn(),
    state,
  };
}

function createRelationInput(state: RelationExtractionPipelineState | null = null) {
  return {
    isBusy: false,
    onCandidateSelectionChange: vi.fn(),
    onContinue: vi.fn(),
    onCreateSelected: vi.fn(),
    onProfileSelectionChange: vi.fn(),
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

    bindings.character.onCandidateSelectionChange('candidate-1', false);
    bindings.relation.onProfileSelectionChange('relation-1', true);
    bindings.canon.onContinue();
    bindings.storyline.onCreateSelected();

    expect(character.onCandidateSelectionChange).toHaveBeenCalledWith('candidate-1', false);
    expect(relation.onProfileSelectionChange).toHaveBeenCalledWith('relation-1', true);
    expect(canon.onContinue).toHaveBeenCalledTimes(1);
    expect(storyline.onCreateSelected).toHaveBeenCalledTimes(1);

    bindings.character.onClose();
    bindings.relation.onClose();

    expect(character.setPipeline).toHaveBeenCalledWith(null);
    expect(character.setIsBusy).toHaveBeenCalledWith(false);
    expect(relation.setPipeline).toHaveBeenCalledWith(null);
    expect(relation.setIsBusy).toHaveBeenCalledWith(false);
  });
});
