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
  // Запускает ход под свежим AbortController; снимает регистрацию по завершении (в т.ч. при ошибке).
  run<T>(key: string, fn: (signal: AbortSignal) => Promise<T>): Promise<T>;
  // Обрывает активный ход по ключу. true — был активный ход, false — обрывать нечего.
  cancel(key: string): boolean;
};

export function createStoryTurnRegistry(): StoryTurnRegistry {
  const active = new Map<string, AbortController>();

  return {
    async run(key, fn) {
      // На сессию допускаем один активный ход: новый страхующе обрывает предыдущий.
      active.get(key)?.abort();
      const controller = new AbortController();
      active.set(key, controller);

      try {
        return await fn(controller.signal);
      } finally {
        if (active.get(key) === controller) {
          active.delete(key);
        }
      }
    },
    cancel(key) {
      const controller = active.get(key);

      if (controller === undefined) {
        return false;
      }

      controller.abort();

      return true;
    },
  };
}
