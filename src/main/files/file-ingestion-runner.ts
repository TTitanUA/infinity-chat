export type FileIngestionRunner = {
  readonly start: () => void;
  readonly stop: () => void;
  readonly runOnce: () => Promise<void>;
  readonly isRunning: () => boolean;
};

export function createFileIngestionRunner(input: {
  readonly ensureCollections: () => Promise<void>;
  readonly claimAndRun: () => Promise<unknown>;
  readonly intervalMs?: number;
  readonly onError?: (error: unknown) => void;
}): FileIngestionRunner {
  const intervalMs = input.intervalMs ?? 1500;
  let timer: ReturnType<typeof setInterval> | null = null;
  let activeRun: Promise<void> | null = null;
  let collectionsReady: Promise<void> | null = null;

  async function runOnce(): Promise<void> {
    if (activeRun !== null) {
      return activeRun;
    }

    activeRun = (async () => {
      collectionsReady ??= Promise.resolve(input.ensureCollections()).catch((error) => {
        collectionsReady = null;
        throw error;
      });
      await collectionsReady;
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
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
    runOnce,
    isRunning: () => timer !== null,
  };
}
