import { describe, expect, it, vi } from 'vitest';
import {
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  applyStoryHubExtractionProfilePersistenceFailure,
  applyStoryHubExtractionProfilePersistenceResult,
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionFindingHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
  startStoryHubExtractionCandidateDiscovery,
  startStoryHubExtractionCandidateExpansion,
  startStoryHubExtractionExpansion,
  startStoryHubExtractionProfilePersistence,
} from '@features/story/story-project-hub-extraction-actions';

describe('story-project-hub-extraction-actions', () => {
  it('creates a close handler that clears pipeline state before clearing busy state', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: null) => {
      calls.push(`pipeline:${String(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });

    const close = createStoryHubExtractionCloseHandler(setPipeline, setIsBusy);

    close();

    expect(setPipeline).toHaveBeenCalledWith(null);
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual(['pipeline:null', 'busy:false']);
  });

  it('returns ready gate items without resetting pipeline or busy state', () => {
    const items = [{ candidateId: 'profile-1' }];
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    const result = resolveStoryHubExtractionSelectionGate(
      {
        items,
        status: 'ready',
      },
      setPipeline,
      setIsBusy,
    );

    expect(result).toBe(items);
    expect(setPipeline).not.toHaveBeenCalled();
    expect(setIsBusy).not.toHaveBeenCalled();
  });

  it('applies empty gate state and clears busy state before returning null', () => {
    const calls: string[] = [];
    const state = {
      message: 'Выберите хотя бы одну карточку.',
      stage: 'error' as const,
    };
    const setPipeline = vi.fn((value: typeof state) => {
      calls.push(`pipeline:${value.message}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });

    const result = resolveStoryHubExtractionSelectionGate(
      {
        state,
        status: 'empty',
      },
      setPipeline,
      setIsBusy,
    );

    expect(result).toBeNull();
    expect(setPipeline).toHaveBeenCalledWith(state);
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual(['pipeline:Выберите хотя бы одну карточку.', 'busy:false']);
  });

  it('returns selected review profiles through a profile selection gate', () => {
    const profiles = [
      { candidateId: 'profile-1', label: 'Анна' },
      { candidateId: 'profile-2', label: 'Борис' },
    ];
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    const result = getStoryHubExtractionSelectedProfiles(
      {
        profiles,
        selectedIds: ['profile-2'],
      },
      'Выберите хотя бы одну карточку.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toEqual([{ candidateId: 'profile-2', label: 'Борис' }]);
    expect(setPipeline).not.toHaveBeenCalled();
    expect(setIsBusy).not.toHaveBeenCalled();
  });

  it('applies profile gate empty state and clears busy state', () => {
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    const result = getStoryHubExtractionSelectedProfiles(
      {
        profiles: [{ candidateId: 'profile-1', label: 'Анна' }],
        selectedIds: [],
      },
      'Выберите хотя бы одну карточку.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toBeNull();
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Выберите хотя бы одну карточку.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });

  it('starts selected profile persistence after selected profiles are ready', () => {
    const calls: string[] = [];
    const profiles = [
      { candidateId: 'profile-1', label: 'Анна' },
      { candidateId: 'profile-2', label: 'Борис' },
    ];
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn((value: boolean) => {
      calls.push(`busy:${String(value)}`);
    });

    const result = startStoryHubExtractionProfilePersistence(
      {
        profiles,
        selectedIds: ['profile-2'],
      },
      'Выберите хотя бы одну карточку.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toEqual([{ candidateId: 'profile-2', label: 'Борис' }]);
    expect(setPipeline).not.toHaveBeenCalled();
    expect(setIsBusy).toHaveBeenCalledWith(true);
    expect(calls).toEqual(['busy:true']);
  });

  it('does not start selected profile persistence when no profile is selected', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: boolean) => {
      calls.push(`busy:${String(value)}`);
    });

    const result = startStoryHubExtractionProfilePersistence(
      {
        profiles: [{ candidateId: 'profile-1', label: 'Анна' }],
        selectedIds: [],
      },
      'Выберите хотя бы одну карточку.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toBeNull();
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Выберите хотя бы одну карточку.',
      stage: 'error',
    });
    expect(calls).toEqual([
      'pipeline:{"message":"Выберите хотя бы одну карточку.","stage":"error"}',
      'busy:false',
    ]);
  });

  it('applies selected profile persistence result as success status after clearing pipeline', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: null) => {
      calls.push(`pipeline:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });

    applyStoryHubExtractionProfilePersistenceResult(
      '2 карточки записаны в кодекс.',
      setPipeline,
      setActionStatus,
    );

    expect(setPipeline).toHaveBeenCalledWith(null);
    expect(setActionStatus).toHaveBeenCalledWith({
      message: '2 карточки записаны в кодекс.',
      tone: 'success',
    });
    expect(calls).toEqual([
      'pipeline:null',
      'status:{"message":"2 карточки записаны в кодекс.","tone":"success"}',
    ]);
  });

  it('applies selected profile persistence failure as an error pipeline state', () => {
    const setPipeline = vi.fn();

    applyStoryHubExtractionProfilePersistenceFailure(
      'Не удалось записать выбранные карточки в кодекс.',
      setPipeline,
    );

    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось записать выбранные карточки в кодекс.',
      stage: 'error',
    });
  });

  it('does not start candidate discovery when the draft is empty', () => {
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();

    const result = startStoryHubExtractionCandidateDiscovery({
      draftMarkdown: '   \n  ',
      emptyDraftMessage: 'Сначала заполните черновик истории.',
      findingMessage: 'Ищу персонажей.',
      setActionStatus,
      setIsBusy,
      setPipeline,
    });

    expect(result).toBe(false);
    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Сначала заполните черновик истории.',
      tone: 'warning',
    });
    expect(setIsBusy).not.toHaveBeenCalled();
    expect(setPipeline).not.toHaveBeenCalled();
  });

  it('starts candidate discovery after clearing action status and applying finding state', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: true) => {
      calls.push(`busy:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });

    const result = startStoryHubExtractionCandidateDiscovery({
      draftMarkdown: 'Ника приезжает в дом у маяка.',
      emptyDraftMessage: 'Сначала заполните черновик истории.',
      findingMessage: 'Ищу персонажей.',
      setActionStatus,
      setIsBusy,
      setPipeline,
    });

    expect(result).toBe(true);
    expect(setIsBusy).toHaveBeenCalledWith(true);
    expect(setActionStatus).toHaveBeenCalledWith(null);
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Ищу персонажей.',
      stage: 'finding',
    });
    expect(calls).toEqual([
      'busy:true',
      'status:null',
      'pipeline:{"message":"Ищу персонажей.","stage":"finding"}',
    ]);
  });

  it('returns selected candidates through a candidate selection gate', () => {
    const candidates = [
      { id: 'candidate-1', label: 'Анна' },
      { id: 'candidate-2', label: 'Борис' },
    ];
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    const result = getStoryHubExtractionSelectedCandidates(
      {
        candidates,
        selectedIds: ['candidate-2'],
      },
      'Выберите хотя бы одного кандидата.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toEqual([{ id: 'candidate-2', label: 'Борис' }]);
    expect(setPipeline).not.toHaveBeenCalled();
    expect(setIsBusy).not.toHaveBeenCalled();
  });

  it('applies candidate gate empty state and clears busy state', () => {
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    const result = getStoryHubExtractionSelectedCandidates(
      {
        candidates: [{ id: 'candidate-1', label: 'Анна' }],
        selectedIds: [],
      },
      'Выберите хотя бы одного кандидата.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toBeNull();
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Выберите хотя бы одного кандидата.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });

  it('starts selected candidate expansion after selected candidates are ready', () => {
    const calls: string[] = [];
    const state = {
      candidates: [
        { id: 'candidate-1', label: 'Анна' },
        { id: 'candidate-2', label: 'Борис' },
      ],
      selectedIds: ['candidate-2'],
    };
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: boolean) => {
      calls.push(`busy:${String(value)}`);
    });

    const result = startStoryHubExtractionCandidateExpansion(
      state,
      'Выберите хотя бы одного кандидата.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toEqual([{ id: 'candidate-2', label: 'Борис' }]);
    expect(setIsBusy).toHaveBeenCalledWith(true);
    expect(setPipeline).toHaveBeenCalledWith({
      candidates: state.candidates,
      currentLabel: 'Борис',
      done: 0,
      selectedIds: ['candidate-2'],
      stage: 'expanding',
      total: 1,
    });
    expect(calls[0]).toBe('busy:true');
  });

  it('does not start selected candidate expansion when no candidate is selected', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: boolean) => {
      calls.push(`busy:${String(value)}`);
    });

    const result = startStoryHubExtractionCandidateExpansion(
      {
        candidates: [{ id: 'candidate-1', label: 'Анна' }],
        selectedIds: [],
      },
      'Выберите хотя бы одного кандидата.',
      setPipeline,
      setIsBusy,
    );

    expect(result).toBeNull();
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Выберите хотя бы одного кандидата.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual([
      'pipeline:{"message":"Выберите хотя бы одного кандидата.","stage":"error"}',
      'busy:false',
    ]);
  });

  it('starts extraction expansion after setting busy state', () => {
    const calls: string[] = [];
    const state = {
      candidates: [
        { id: 'candidate-1', label: 'Анна' },
        { id: 'candidate-2', label: 'Борис' },
      ],
      selectedIds: ['candidate-1', 'candidate-2'],
    };
    const selectedCandidates = [state.candidates[1]];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: true) => {
      calls.push(`busy:${String(value)}`);
    });

    startStoryHubExtractionExpansion(state, selectedCandidates, setPipeline, setIsBusy);

    expect(setIsBusy).toHaveBeenCalledWith(true);
    expect(setPipeline).toHaveBeenCalledWith({
      candidates: state.candidates,
      currentLabel: 'Борис',
      done: 0,
      selectedIds: ['candidate-1', 'candidate-2'],
      stage: 'expanding',
      total: 1,
    });
    expect(calls[0]).toBe('busy:true');
  });

  it('uses an empty current label when expansion starts without a candidate label', () => {
    const state = {
      candidates: [{ id: 'candidate-1' }],
      selectedIds: ['candidate-1'],
    };
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    startStoryHubExtractionExpansion(state, [], setPipeline, setIsBusy);

    expect(setPipeline).toHaveBeenCalledWith({
      candidates: state.candidates,
      currentLabel: '',
      done: 0,
      selectedIds: ['candidate-1'],
      stage: 'expanding',
      total: 0,
    });
  });

  it('creates a progress handler that applies expansion progress state', () => {
    const state = {
      candidates: [
        { id: 'candidate-1', label: 'Анна' },
        { id: 'candidate-2', label: 'Борис' },
      ],
      selectedIds: ['candidate-1', 'candidate-2'],
    };
    const setPipeline = vi.fn();

    const handleProgress = createStoryHubExtractionProgressHandler(state, setPipeline);

    handleProgress({ candidate: state.candidates[1], done: 1, total: 2 });

    expect(setPipeline).toHaveBeenCalledWith({
      candidates: state.candidates,
      currentLabel: 'Борис',
      done: 1,
      selectedIds: ['candidate-1', 'candidate-2'],
      stage: 'expanding',
      total: 2,
    });
  });

  it('reuses the progress handler for later progress updates', () => {
    const state = {
      candidates: [
        { id: 'candidate-1', label: 'Анна' },
        { id: 'candidate-2', label: 'Борис' },
      ],
      selectedIds: ['candidate-1', 'candidate-2'],
    };
    const setPipeline = vi.fn();

    const handleProgress = createStoryHubExtractionProgressHandler(state, setPipeline);

    handleProgress({ candidate: state.candidates[0], done: 1, total: 2 });
    handleProgress({ candidate: state.candidates[1], done: 2, total: 2 });

    expect(setPipeline).toHaveBeenCalledTimes(2);
    expect(setPipeline).toHaveBeenLastCalledWith({
      candidates: state.candidates,
      currentLabel: 'Борис',
      done: 2,
      selectedIds: ['candidate-1', 'candidate-2'],
      stage: 'expanding',
      total: 2,
    });
  });

  it('applies an empty expansion result as an error and clears busy state', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });

    applyStoryHubExtractionExpansionResult(
      { message: 'AI не вернул карточки.', status: 'empty' },
      setPipeline,
      setIsBusy,
    );

    expect(setPipeline).toHaveBeenCalledWith({
      message: 'AI не вернул карточки.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual([
      'pipeline:{"message":"AI не вернул карточки.","stage":"error"}',
      'busy:false',
    ]);
  });

  it('applies a profile expansion result as review state and clears busy state', () => {
    const profiles = [
      { candidateId: 'profile-1', label: 'Анна' },
      { candidateId: 'profile-2', label: 'Борис' },
    ];
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    applyStoryHubExtractionExpansionResult({ profiles, status: 'profiles' }, setPipeline, setIsBusy);

    expect(setPipeline).toHaveBeenCalledWith({
      profiles,
      selectedIds: ['profile-1', 'profile-2'],
      stage: 'review',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });

  it('applies an expansion failure message as an error and clears busy state', () => {
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    applyStoryHubExtractionExpansionFailure(
      'Не удалось подготовить профили.',
      setPipeline,
      setIsBusy,
    );

    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось подготовить профили.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });

  it('creates a finding handler that applies finding pipeline state', () => {
    const setPipeline = vi.fn();

    const handleFinding = createStoryHubExtractionFindingHandler(setPipeline);

    handleFinding('Проверяю найденных кандидатов.');

    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Проверяю найденных кандидатов.',
      stage: 'finding',
    });
  });

  it('reuses the finding handler for later finding messages', () => {
    const setPipeline = vi.fn();

    const handleFinding = createStoryHubExtractionFindingHandler(setPipeline);

    handleFinding('Черновой поиск.');
    handleFinding('Валидация результата.');

    expect(setPipeline).toHaveBeenCalledTimes(2);
    expect(setPipeline).toHaveBeenLastCalledWith({
      message: 'Валидация результата.',
      stage: 'finding',
    });
  });

  it('applies an empty candidate result as warning status, error state and clears busy state', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });

    applyStoryHubExtractionCandidateResult(
      { message: 'AI не нашел кандидатов.', status: 'empty' },
      setPipeline,
      setIsBusy,
      setActionStatus,
    );

    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'AI не нашел кандидатов.',
      tone: 'warning',
    });
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'AI не нашел кандидатов.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual([
      'status:{"message":"AI не нашел кандидатов.","tone":"warning"}',
      'pipeline:{"message":"AI не нашел кандидатов.","stage":"error"}',
      'busy:false',
    ]);
  });

  it('applies a candidates result as selecting state and clears busy state', () => {
    const candidates = [
      { id: 'candidate-1', label: 'Анна' },
      { id: 'candidate-2', label: 'Борис' },
    ];
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();

    applyStoryHubExtractionCandidateResult(
      { candidates, status: 'candidates' },
      setPipeline,
      setIsBusy,
      setActionStatus,
    );

    expect(setActionStatus).not.toHaveBeenCalled();
    expect(setPipeline).toHaveBeenCalledWith({
      candidates,
      selectedIds: ['candidate-1', 'candidate-2'],
      stage: 'selecting',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });

  it('applies a candidate discovery failure as danger status, error state and clears busy state', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });

    applyStoryHubExtractionCandidateFailure(
      'Не удалось создать персонажей из черновика.',
      'Не удалось найти персонажей в черновике.',
      setPipeline,
      setIsBusy,
      setActionStatus,
    );

    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Не удалось создать персонажей из черновика.',
      tone: 'danger',
    });
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось найти персонажей в черновике.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual([
      'status:{"message":"Не удалось создать персонажей из черновика.","tone":"danger"}',
      'pipeline:{"message":"Не удалось найти персонажей в черновике.","stage":"error"}',
      'busy:false',
    ]);
  });
});
