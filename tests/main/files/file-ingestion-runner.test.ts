// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createFileIngestionRunner } from '@main/files/file-ingestion-runner';

describe('file ingestion runner', () => {
  it('ensures collections once and runs at most one claim loop at a time', async () => {
    const ensureCollections = vi.fn();
    const claimAndRun = vi.fn().mockResolvedValueOnce({ fileId: 'file-1' }).mockResolvedValue(null);
    const runner = createFileIngestionRunner({
      ensureCollections,
      claimAndRun,
      intervalMs: 1000,
      onError: vi.fn(),
    });

    await Promise.all([runner.runOnce(), runner.runOnce()]);

    expect(ensureCollections).toHaveBeenCalledTimes(1);
    expect(claimAndRun).toHaveBeenCalledTimes(1);
  });

  it('starts and stops a polling timer', () => {
    vi.useFakeTimers();
    const runner = createFileIngestionRunner({
      ensureCollections: vi.fn(),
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
