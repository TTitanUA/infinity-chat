import type { UserFacingError } from '@shared/ipc';

export type ProviderErrorCode =
  | 'provider_auth'
  | 'provider_rate_limit'
  | 'provider_bad_request'
  | 'provider_network'
  | 'provider_unavailable'
  | 'provider_stream_parse'
  | 'provider_unknown';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly details: unknown;

  constructor(input: {
    readonly code: ProviderErrorCode;
    readonly message: string;
    readonly status?: number | null;
    readonly retryable?: boolean;
    readonly details?: unknown;
  }) {
    super(input.message);
    this.name = 'ProviderError';
    this.code = input.code;
    this.status = input.status ?? null;
    this.retryable = input.retryable ?? false;
    this.details = input.details;
  }
}

export function providerErrorToUserFacing(error: ProviderError): UserFacingError {
  if (error.code === 'provider_auth') {
    return { code: 'unavailable', message: 'Провайдер отклонил ключ доступа.' };
  }

  if (error.code === 'provider_rate_limit') {
    return { code: 'unavailable', message: 'Провайдер временно ограничил запросы.' };
  }

  if (error.code === 'provider_network') {
    return { code: 'unavailable', message: 'Не удалось подключиться к провайдеру.' };
  }

  return { code: 'unavailable', message: 'Провайдер не смог выполнить запрос.' };
}
