import { describe, expect, it } from 'vitest';
import {
  createStoryHubErrorPipelineState,
  createStoryHubExpandingPipelineState,
  createStoryHubExtractionSelectionHandlers,
  createStoryHubExtractionSelectionUpdater,
  createStoryHubFindingPipelineState,
  createStoryHubReviewPipelineState,
  createStoryHubSelectingPipelineState,
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  getStoryHubSelectedCandidates,
  getStoryHubSelectedPipelineCandidates,
  getStoryHubSelectedPipelineProfiles,
  getStoryHubSelectedProfiles,
  updateStoryHubExtractionSelection,
  updateStoryHubSelectedIds,
} from '@features/story/story-project-hub-selection-model';

type TestPipelineState =
  | {
      readonly message: string;
      readonly stage: 'finding';
    }
  | {
      readonly candidates: readonly { readonly id: string }[];
      readonly selectedIds: readonly string[];
      readonly stage: 'selecting';
    }
  | {
      readonly profiles: readonly { readonly candidateId: string }[];
      readonly selectedIds: readonly string[];
      readonly stage: 'review';
    }
  | {
      readonly message: string;
      readonly stage: 'error';
    };

describe('story-project-hub-selection-model', () => {
  it('adds selected ids without duplicates and preserves order', () => {
    expect(updateStoryHubSelectedIds(['candidate-1'], 'candidate-2', true)).toEqual([
      'candidate-1',
      'candidate-2',
    ]);
    expect(updateStoryHubSelectedIds(['candidate-1'], 'candidate-1', true)).toEqual([
      'candidate-1',
    ]);
  });

  it('removes deselected ids and preserves remaining order', () => {
    expect(
      updateStoryHubSelectedIds(
        ['candidate-1', 'candidate-2', 'candidate-3'],
        'candidate-2',
        false,
      ),
    ).toEqual(['candidate-1', 'candidate-3']);
  });

  it('updates matching selecting and review pipeline stages', () => {
    const selectingState: TestPipelineState = {
      candidates: [{ id: 'candidate-1' }, { id: 'candidate-2' }],
      selectedIds: ['candidate-1'],
      stage: 'selecting',
    };
    const reviewState: TestPipelineState = {
      profiles: [{ candidateId: 'profile-1' }, { candidateId: 'profile-2' }],
      selectedIds: ['profile-1', 'profile-2'],
      stage: 'review',
    };

    expect(
      updateStoryHubExtractionSelection(selectingState, 'selecting', 'candidate-2', true),
    ).toEqual({
      ...selectingState,
      selectedIds: ['candidate-1', 'candidate-2'],
    });
    expect(updateStoryHubExtractionSelection(reviewState, 'review', 'profile-1', false)).toEqual({
      ...reviewState,
      selectedIds: ['profile-2'],
    });
  });

  it('keeps non-matching or non-selectable pipeline states unchanged', () => {
    const findingState: TestPipelineState = {
      message: 'Ищу кандидатов.',
      stage: 'finding',
    };
    const errorState: TestPipelineState = {
      message: 'Не удалось завершить пайплайн.',
      stage: 'error',
    };
    const reviewState: TestPipelineState = {
      profiles: [{ candidateId: 'profile-1' }],
      selectedIds: ['profile-1'],
      stage: 'review',
    };

    expect(updateStoryHubExtractionSelection(null, 'selecting', 'candidate-1', true)).toBeNull();
    expect(updateStoryHubExtractionSelection(findingState, 'selecting', 'candidate-1', true)).toBe(
      findingState,
    );
    expect(updateStoryHubExtractionSelection(errorState, 'review', 'profile-1', false)).toBe(
      errorState,
    );
    expect(updateStoryHubExtractionSelection(reviewState, 'selecting', 'profile-1', false)).toBe(
      reviewState,
    );
  });

  it('creates a reusable updater for matching extraction selection stages', () => {
    const selectingState: TestPipelineState = {
      candidates: [{ id: 'candidate-1' }, { id: 'candidate-2' }],
      selectedIds: ['candidate-1'],
      stage: 'selecting',
    };
    const reviewState: TestPipelineState = {
      profiles: [{ candidateId: 'profile-1' }, { candidateId: 'profile-2' }],
      selectedIds: ['profile-1', 'profile-2'],
      stage: 'review',
    };

    const selectCandidate = createStoryHubExtractionSelectionUpdater(
      'selecting',
      'candidate-2',
      true,
    );
    const deselectProfile = createStoryHubExtractionSelectionUpdater('review', 'profile-1', false);

    expect(selectCandidate(selectingState)).toEqual({
      ...selectingState,
      selectedIds: ['candidate-1', 'candidate-2'],
    });
    expect(deselectProfile(reviewState)).toEqual({
      ...reviewState,
      selectedIds: ['profile-2'],
    });
  });

  it('keeps null and non-matching extraction selection stages unchanged through the updater', () => {
    const findingState: TestPipelineState = {
      message: 'Ищу кандидатов.',
      stage: 'finding',
    };
    const reviewState: TestPipelineState = {
      profiles: [{ candidateId: 'profile-1' }],
      selectedIds: ['profile-1'],
      stage: 'review',
    };
    const selectCandidate = createStoryHubExtractionSelectionUpdater(
      'selecting',
      'candidate-1',
      true,
    );

    expect(selectCandidate(null)).toBeNull();
    expect(selectCandidate(findingState)).toBe(findingState);
    expect(selectCandidate(reviewState)).toBe(reviewState);
  });

  it('creates candidate and profile selection handlers for a pipeline setter', () => {
    const selectingState: TestPipelineState = {
      candidates: [{ id: 'candidate-1' }, { id: 'candidate-2' }],
      selectedIds: ['candidate-1'],
      stage: 'selecting',
    };
    const reviewState: TestPipelineState = {
      profiles: [{ candidateId: 'profile-1' }, { candidateId: 'profile-2' }],
      selectedIds: ['profile-1', 'profile-2'],
      stage: 'review',
    };
    let capturedUpdater: ((state: TestPipelineState | null) => TestPipelineState | null) | null =
      null;
    const setPipeline = (
      updater: (state: TestPipelineState | null) => TestPipelineState | null,
    ) => {
      capturedUpdater = updater;
    };

    const handlers = createStoryHubExtractionSelectionHandlers(setPipeline);

    handlers.onCandidateSelectionChange('candidate-2', true);
    expect(capturedUpdater?.(selectingState)).toEqual({
      ...selectingState,
      selectedIds: ['candidate-1', 'candidate-2'],
    });
    handlers.onProfileSelectionChange('profile-1', false);
    expect(capturedUpdater?.(reviewState)).toEqual({
      ...reviewState,
      selectedIds: ['profile-2'],
    });
  });

  it('returns selected candidates in source order without duplicating ids', () => {
    const candidates = [
      { evidence: 'Первый кандидат.', id: 'candidate-1', label: 'Первый' },
      { evidence: 'Второй кандидат.', id: 'candidate-2', label: 'Второй' },
      { evidence: 'Третий кандидат.', id: 'candidate-3', label: 'Третий' },
    ];

    expect(
      getStoryHubSelectedCandidates(candidates, [
        'candidate-3',
        'candidate-missing',
        'candidate-1',
        'candidate-3',
      ]),
    ).toEqual([candidates[0], candidates[2]]);
  });

  it('returns selected profiles in source order by candidate id', () => {
    const profiles = [
      { candidateId: 'profile-1', label: 'Первый профиль' },
      { candidateId: 'profile-2', label: 'Второй профиль' },
      { candidateId: 'profile-3', label: 'Третий профиль' },
    ];

    expect(getStoryHubSelectedProfiles(profiles, ['profile-2', 'profile-missing'])).toEqual([
      profiles[1],
    ]);
  });

  it('derives selected candidates and profiles directly from pipeline state', () => {
    const selectingState = {
      candidates: [
        { id: 'candidate-1', label: 'Первый кандидат' },
        { id: 'candidate-2', label: 'Второй кандидат' },
      ],
      selectedIds: ['candidate-2'],
      stage: 'selecting',
    } as const;
    const reviewState = {
      profiles: [
        { candidateId: 'profile-1', label: 'Первый профиль' },
        { candidateId: 'profile-2', label: 'Второй профиль' },
      ],
      selectedIds: ['profile-1'],
      stage: 'review',
    } as const;

    expect(getStoryHubSelectedPipelineCandidates(selectingState)).toEqual([
      selectingState.candidates[1],
    ]);
    expect(getStoryHubSelectedPipelineProfiles(reviewState)).toEqual([reviewState.profiles[0]]);
  });

  it('returns a ready candidate gate when selected candidates exist', () => {
    const selectingState = {
      candidates: [
        { id: 'candidate-1', label: 'Первый кандидат' },
        { id: 'candidate-2', label: 'Второй кандидат' },
      ],
      selectedIds: ['candidate-2'],
      stage: 'selecting',
    } as const;

    expect(
      getStoryHubCandidateSelectionGate(selectingState, 'Выберите хотя бы одного кандидата.'),
    ).toEqual({
      items: [selectingState.candidates[1]],
      status: 'ready',
    });
  });

  it('returns an empty candidate gate when selected ids match no candidates', () => {
    const selectingState = {
      candidates: [{ id: 'candidate-1', label: 'Первый кандидат' }],
      selectedIds: ['missing-candidate'],
      stage: 'selecting',
    } as const;

    expect(
      getStoryHubCandidateSelectionGate(selectingState, 'Выберите хотя бы одного кандидата.'),
    ).toEqual({
      state: {
        message: 'Выберите хотя бы одного кандидата.',
        stage: 'error',
      },
      status: 'empty',
    });
  });

  it('returns a ready profile gate when selected profiles exist', () => {
    const reviewState = {
      profiles: [
        { candidateId: 'profile-1', label: 'Первый профиль' },
        { candidateId: 'profile-2', label: 'Второй профиль' },
      ],
      selectedIds: ['profile-1'],
      stage: 'review',
    } as const;

    expect(getStoryHubProfileSelectionGate(reviewState, 'Выберите хотя бы одну карточку.')).toEqual(
      {
        items: [reviewState.profiles[0]],
        status: 'ready',
      },
    );
  });

  it('returns an empty profile gate when no profiles are selected', () => {
    const reviewState = {
      profiles: [{ candidateId: 'profile-1', label: 'Первый профиль' }],
      selectedIds: [],
      stage: 'review',
    } as const;

    expect(getStoryHubProfileSelectionGate(reviewState, 'Выберите хотя бы одну карточку.')).toEqual(
      {
        state: {
          message: 'Выберите хотя бы одну карточку.',
          stage: 'error',
        },
        status: 'empty',
      },
    );
  });

  it('creates finding and error pipeline states with caller-owned messages', () => {
    expect(createStoryHubFindingPipelineState('Ищу кандидатов.')).toEqual({
      message: 'Ищу кандидатов.',
      stage: 'finding',
    });
    expect(createStoryHubErrorPipelineState('Не удалось завершить пайплайн.')).toEqual({
      message: 'Не удалось завершить пайплайн.',
      stage: 'error',
    });
  });

  it('creates selecting pipeline state with all candidates selected in source order', () => {
    const candidates = [
      { id: 'candidate-1', label: 'Первый кандидат' },
      { id: 'candidate-2', label: 'Второй кандидат' },
    ] as const;

    expect(createStoryHubSelectingPipelineState(candidates)).toEqual({
      candidates,
      selectedIds: ['candidate-1', 'candidate-2'],
      stage: 'selecting',
    });
    expect(createStoryHubSelectingPipelineState([])).toEqual({
      candidates: [],
      selectedIds: [],
      stage: 'selecting',
    });
  });

  it('creates review pipeline state with all profiles selected in source order', () => {
    const profiles = [
      { candidateId: 'profile-1', label: 'Первый профиль' },
      { candidateId: 'profile-2', label: 'Второй профиль' },
    ] as const;

    expect(createStoryHubReviewPipelineState(profiles)).toEqual({
      profiles,
      selectedIds: ['profile-1', 'profile-2'],
      stage: 'review',
    });
    expect(createStoryHubReviewPipelineState([])).toEqual({
      profiles: [],
      selectedIds: [],
      stage: 'review',
    });
  });

  it('creates expanding pipeline state while preserving source candidates and selected ids', () => {
    const selectingState = {
      candidates: [
        { id: 'candidate-1', label: 'Первый кандидат' },
        { id: 'candidate-2', label: 'Второй кандидат' },
      ],
      selectedIds: ['candidate-2'],
      stage: 'selecting',
    } as const;

    expect(
      createStoryHubExpandingPipelineState(selectingState, {
        currentLabel: 'Второй кандидат',
        done: 1,
        total: 3,
      }),
    ).toEqual({
      candidates: selectingState.candidates,
      currentLabel: 'Второй кандидат',
      done: 1,
      selectedIds: ['candidate-2'],
      stage: 'expanding',
      total: 3,
    });
  });
});
