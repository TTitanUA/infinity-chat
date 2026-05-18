import { ZodError } from 'zod';
import { ProviderError, providerErrorToUserFacing } from '@main/providers/provider-errors';
import { mapZodIssuesToFieldErrors, type UserFacingError } from '@shared/ipc';

export function toUserFacingError(error: unknown): UserFacingError {
  if (error instanceof ZodError) {
    return {
      code: 'validation',
      message: 'Некорректные данные запроса.',
      fieldErrors: mapZodIssuesToFieldErrors(error.issues),
    };
  }

  if (error instanceof RangeError) {
    return {
      code: 'validation',
      message: error.message,
    };
  }

  if (error instanceof ProviderError) {
    return providerErrorToUserFacing(error);
  }

  if (error instanceof Error && /not found|missing/i.test(error.message)) {
    return {
      code: 'not_found',
      message: 'Запрошенная запись не найдена.',
    };
  }

  return {
    code: 'internal',
    message: 'Не удалось выполнить действие. Попробуйте еще раз.',
  };
}
