import { sql, type RawBuilder } from 'kysely';
import type { JsonValue } from './schema';

export function encodeJson(value: unknown): JsonValue {
  let encoded: string | undefined;

  try {
    encoded = JSON.stringify(value);
  } catch (error) {
    throw new TypeError('Value must be JSON-serializable.', { cause: error });
  }

  if (encoded === undefined) {
    throw new TypeError('Value must be JSON-serializable.');
  }

  return JSON.parse(encoded) as JsonValue;
}

export function decodeJson<T>(value: unknown): T {
  if (typeof value !== 'string') {
    return value as T;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return value as T;
  }
}

export function jsonb(value: unknown): RawBuilder<JsonValue> {
  return sql`${JSON.stringify(encodeJson(value))}::jsonb`;
}
