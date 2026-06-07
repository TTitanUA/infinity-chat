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
    onContinue: vi.fn(),
    onCreateSelected: vi.fn(),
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
