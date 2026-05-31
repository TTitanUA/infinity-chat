const postgresUniqueViolationCode = '23505';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isPostgresUniqueViolation(
  error: unknown,
  constraintName?: string,
): boolean {
  if (!isRecord(error) || error.code !== postgresUniqueViolationCode) {
    return false;
  }

  return constraintName === undefined || error.constraint === constraintName;
}
