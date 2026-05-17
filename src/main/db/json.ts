export function encodeJson(value: unknown): string {
  try {
    const encoded = JSON.stringify(value);

    if (encoded === undefined) {
      throw new TypeError('Value must be JSON-serializable.');
    }

    return encoded;
  } catch (error) {
    if (error instanceof TypeError && error.message.includes('JSON-serializable')) {
      throw error;
    }

    throw new TypeError('Value must be JSON-serializable.');
  }
}

export function decodeJson<T>(value: string): T {
  return JSON.parse(value) as T;
}
