import type { ZodIssue } from 'zod';

export type UserFacingErrorCode =
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'unavailable'
  | 'internal';

export type FieldError = {
  readonly path: string;
  readonly message: string;
};

export type UserFacingError = {
  readonly code: UserFacingErrorCode;
  readonly message: string;
  readonly fieldErrors?: readonly FieldError[];
};

export type IpcEnvelope<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: UserFacingError };

export class InfinityApiError extends Error {
  readonly userFacing: UserFacingError;

  constructor(userFacing: UserFacingError) {
    super(userFacing.message);
    this.name = 'InfinityApiError';
    this.userFacing = userFacing;
  }
}

export function mapZodIssuesToFieldErrors(issues: readonly ZodIssue[]): FieldError[] {
  return issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}
