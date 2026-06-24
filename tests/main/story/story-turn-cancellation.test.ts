import { describe, expect, it } from 'vitest';
import {
  createStoryTurnRegistry,
  isStoryTurnAbort,
  StoryTurnCancelledError,
  storyTurnKey,
} from '@main/story/story-turn-cancellation';

describe('story turn cancellation registry', () => {
  it('cancel returns false when no turn is active for the session', () => {
    const registry = createStoryTurnRegistry();

    expect(registry.cancel(storyTurnKey('project-1', 'scene-1'))).toBe(false);
  });

  it('aborts the running turn signal on cancel and releases the slot afterwards', async () => {
    const registry = createStoryTurnRegistry();
    const key = storyTurnKey('project-1', 'scene-1');
    let abortedDuringRun = false;

    const run = registry.run(key, async (signal) => {
      expect(registry.cancel(key)).toBe(true);
      abortedDuringRun = signal.aborted;
      return 'done';
    });

    await expect(run).resolves.toBe('done');
    expect(abortedDuringRun).toBe(true);
    // Slot released after the run settled — nothing left to cancel.
    expect(registry.cancel(key)).toBe(false);
  });

  it('keeps separate controllers per session key', async () => {
    const registry = createStoryTurnRegistry();
    const keyA = storyTurnKey('project-1', 'scene-a');
    const keyB = storyTurnKey('project-1', 'scene-b');

    await registry.run(keyA, async (signal) => {
      // Cancelling another session does not abort this one.
      expect(registry.cancel(keyB)).toBe(false);
      expect(signal.aborted).toBe(false);
    });
  });

  it('detects aborts from a tripped signal, AbortError and StoryTurnCancelledError', () => {
    const controller = new AbortController();
    expect(isStoryTurnAbort(controller.signal)).toBe(false);

    controller.abort();
    expect(isStoryTurnAbort(controller.signal)).toBe(true);

    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    expect(isStoryTurnAbort(undefined, abortError)).toBe(true);
    expect(isStoryTurnAbort(undefined, new StoryTurnCancelledError())).toBe(true);
    expect(isStoryTurnAbort(undefined, new Error('real failure'))).toBe(false);
  });
});
