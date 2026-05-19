export const SEARCH_HIT_OPEN = '\u0002';
export const SEARCH_HIT_CLOSE = '\u0003';

const SEARCH_TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;

export function normalizeMessageSearchQuery(input: string): string | null {
  if (input.includes('_')) {
    return null;
  }

  const tokens =
    input
      .match(SEARCH_TOKEN_PATTERN)
      ?.map((token) => token.trim().toLocaleLowerCase('ru-RU'))
      .filter(Boolean) ?? [];

  if (tokens.length === 0) {
    return null;
  }

  return tokens.map((token) => `${token}:*`).join(' & ');
}
