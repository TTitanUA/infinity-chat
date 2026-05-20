// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createMemoryExtractionRunner } from '@main/memory/memory-extraction-runner';

describe('memory extraction runner', () => {
  it('runs at most one claim loop at a time', async () => {
    const claimAndRun = vi.fn().mockResolvedValueOnce({ candidateCount: 1 }).mockResolvedValue(null);
    const runner = createMemoryExtractionRunner({
      claimAndRun,
      intervalMs: 1000,
      onError: vi.fn(),
    });

    await Promise.all([runner.runOnce(), runner.runOnce()]);

    expect(claimAndRun).toHaveBeenCalledTimes(1);
  });

  it('starts and stops a polling timer', () => {
    vi.useFakeTimers();
    const runner = createMemoryExtractionRunner({
      claimAndRun: vi.fn(async () => null),
      intervalMs: 1000,
      onError: vi.fn(),
    });

    runner.start();
    runner.start();
    vi.advanceTimersByTime(2500);
    runner.stop();
    vi.advanceTimersByTime(2500);

    expect(runner.isRunning()).toBe(false);
    vi.useRealTimers();
  });
});
