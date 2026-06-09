import type { UserFacingError } from '@shared/ipc';

export function toStorySessionUserFacingError(error: unknown, fallback: string): UserFacingError {
  const userFacing =
    typeof error === 'object' && error !== null && 'userFacing' in error ? error.userFacing : null;

  if (
    typeof userFacing === 'object' &&
    userFacing !== null &&
    'message' in userFacing &&
    typeof userFacing.message === 'string'
  ) {
    return userFacing as UserFacingError;
  }

  return {
    code: 'internal',
    message: fallback,
  };
}
