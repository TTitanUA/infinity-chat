export function encodeJson(value: unknown): string {
  let encoded: string | undefined;

  try {
    encoded = JSON.stringify(value);
  } catch (error) {
    throw new TypeError('Value must be JSON-serializable.', { cause: error });
  }

  if (encoded === undefined) {
    throw new TypeError('Value must be JSON-serializable.');
  }

  return encoded;
}

export function decodeJson<T>(value: string): T {
  return JSON.parse(value) as T;
}
