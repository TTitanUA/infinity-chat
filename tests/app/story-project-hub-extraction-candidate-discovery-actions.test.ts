import { describe, expect, it, vi } from 'vitest';
import {
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  createStoryHubExtractionFindingHandler,
  startStoryHubExtractionCandidateDiscovery,
} from '@features/story/story-project-hub-extraction-actions';

describe('story-project-hub-extraction-candidate-discovery-actions', () => {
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
