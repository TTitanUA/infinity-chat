export const SEARCH_HIT_OPEN = '\u0002';
export const SEARCH_HIT_CLOSE = '\u0003';

const SEARCH_TOKEN_PATTERN = /[\p{L}\p{N}_]+/gu;

function quoteFtsPrefixToken(token: string): string {
  return `"${token.replaceAll('"', '""')}"*`;
}

export function normalizeMessageSearchQuery(input: string): string | null {
  const tokens =
    input
      .match(SEARCH_TOKEN_PATTERN)
      ?.map((token) => token.trim())
      .filter(Boolean) ?? [];

  if (tokens.length === 0) {
    return null;
  }

  return tokens.map(quoteFtsPrefixToken).join(' AND ');
}
