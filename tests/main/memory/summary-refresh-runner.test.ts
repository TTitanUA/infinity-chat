// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createSummaryRefreshRunner } from '@main/memory/summary-refresh-runner';

describe('summary refresh runner', () => {
  it('shares one active claim across concurrent runOnce calls', async () => {
    const claimAndRun = vi
      .fn()
      .mockResolvedValueOnce({ status: 'refreshed' })
      .mockResolvedValue(null);
    const runner = createSummaryRefreshRunner({
      claimAndRun,
      intervalMs: 1000,
      onError: vi.fn(),
    });

    await Promise.all([runner.runOnce(), runner.runOnce()]);

    expect(claimAndRun).toHaveBeenCalledTimes(1);
  });

  it('starts idempotently and stop clears the polling timer', async () => {
    vi.useFakeTimers();
    const runner = createSummaryRefreshRunner({
      claimAndRun: vi.fn(async () => null),
      intervalMs: 1000,
      onError: vi.fn(),
    });

    runner.start();
    runner.start();
    vi.advanceTimersByTime(2500);
    await runner.stop();
    vi.advanceTimersByTime(2500);

    expect(runner.isRunning()).toBe(false);
    vi.useRealTimers();
  });

  it('waits for an active run during stop and does not run new interval ticks after stop', async () => {
    let resolveClaim: (() => void) | null = null;
    let stopSettled = false;
    const claimAndRun = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveClaim = resolve;
        }),
    );
    const runner = createSummaryRefreshRunner({
      claimAndRun,
      intervalMs: 1000,
      onError: vi.fn(),
    });

    const runPromise = runner.runOnce();
    const stopPromise = runner.stop().then(() => {
      stopSettled = true;
    });

    await Promise.resolve();

    expect(stopSettled).toBe(false);

    resolveClaim?.();
    await stopPromise;
    await runPromise;

    vi.useFakeTimers();
    runner.start();
    await runner.stop();
    vi.advanceTimersByTime(2500);
    vi.useRealTimers();

    expect(claimAndRun).toHaveBeenCalledTimes(1);
  });
});
