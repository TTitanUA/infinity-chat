import { describe, expect, it, vi } from 'vitest';
import { createStoryHubExtractionCloseHandler } from '@features/story/story-project-hub-extraction-actions';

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
});
