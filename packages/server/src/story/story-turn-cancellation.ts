/**
 * Серверная отмена хода истории (#3 плейтест-фидбека «нельзя остановить ответ агента»).
 *
 * Реестр держит по одному AbortController на активный ход сессии. Стримовые методы рантайма
 * (sendTurn/rollbackToMessage/regenerateAssistantMessage) запускают ход через `run`, который
 * регистрирует контроллер и прокидывает его signal в пайплайн (вплоть до fetch к модели в
 * streamChat). `cancel` обрывает активный ход — модель прекращает генерацию, а вызывающий код
 * откатывает недописанный ход (см. StoryTurnCancelledError).
 */

export class StoryTurnCancelledError extends Error {
  constructor(message = 'Ход остановлен пользователем.') {
    super(message);
    this.name = 'StoryTurnCancelledError';
  }
}

// Это отмена хода (а не реальная ошибка)? true, если signal оборван или ошибка — AbortError.
export function isStoryTurnAbort(signal: AbortSignal | undefined, error?: unknown): boolean {
  if (signal?.aborted === true) {
    return true;
  }

  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error instanceof StoryTurnCancelledError)
  );
}

export function storyTurnKey(projectId: string, sessionId: string): string {
  return `${projectId}::${sessionId}`;
}

export type StoryTurnRegistry = {
  // Запускает ход под свежим AbortController; снимает регистрацию по завершении (в т.ч. при
  // ошибке). Прежний активный ход сессии обрывается И ДОЖИДАЕТСЯ (join) до старта нового: без
  // join абортированный ход продолжал дописывать write-back'и (9a/9b) параллельно деструктивному
  // каскаду перегенерации — гонка «каскад отката vs живой ход» (ревью отката, находка № 1).
  run<T>(key: string, fn: (signal: AbortSignal) => Promise<T>): Promise<T>;
  // Обрывает активный ход по ключу. true — был активный ход, false — обрывать нечего.
  cancel(key: string): boolean;
};

export function createStoryTurnRegistry(): StoryTurnRegistry {
  const active = new Map<string, { controller: AbortController; settled: Promise<void> }>();

  return {
    async run(key, fn) {
      // На сессию допускаем один активный ход: новый обрывает предыдущий и ЖДЁТ его полного
      // завершения (включая пост-прозные стадии), прежде чем начать собственную работу.
      const previous = active.get(key);

      if (previous !== undefined) {
        previous.controller.abort();
        await previous.settled;
      }

      const controller = new AbortController();
      const entry = { controller, settled: Promise.resolve() };

      active.set(key, entry);

      const execution = fn(controller.signal);

      entry.settled = execution.then(
        () => undefined,
        () => undefined,
      );

      try {
        return await execution;
      } finally {
        if (active.get(key) === entry) {
          active.delete(key);
        }
      }
    },
    cancel(key) {
      const entry = active.get(key);

      if (entry === undefined) {
        return false;
      }

      entry.controller.abort();

      return true;
    },
  };
}
