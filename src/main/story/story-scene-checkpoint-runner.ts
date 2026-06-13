export type StorySceneCheckpointRunner = {
  readonly start: () => void;
  readonly stop: () => Promise<void>;
  readonly runOnce: () => Promise<void>;
  readonly isRunning: () => boolean;
};

export function createStorySceneCheckpointRunner(input: {
  readonly claimAndRun: () => Promise<unknown>;
  readonly intervalMs?: number;
  readonly onError?: (error: unknown) => void;
}): StorySceneCheckpointRunner {
  const intervalMs = input.intervalMs ?? 2500;
  let timer: ReturnType<typeof setInterval> | null = null;
  let activeRun: Promise<void> | null = null;

  async function runOnce(): Promise<void> {
    if (activeRun !== null) {
      return activeRun;
    }

    activeRun = (async () => {
      await input.claimAndRun();
    })()
      .catch((error) => {
        input.onError?.(error);
      })
      .finally(() => {
        activeRun = null;
      });

    return activeRun;
  }

  return {
    start() {
      if (timer !== null) {
        return;
      }

      timer = setInterval(() => {
        void runOnce();
      }, intervalMs);
    },
    async stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }

      if (activeRun !== null) {
        await activeRun;
      }
    },
    runOnce,
    isRunning: () => timer !== null,
  };
}
