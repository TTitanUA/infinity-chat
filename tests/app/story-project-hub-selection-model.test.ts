import { describe, expect, it } from 'vitest';
import {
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
});
