export function looksLikeRerankerModel(...values: Array<string | null | undefined>): boolean {
  return values.some((value) => value?.toLowerCase().includes('rerank') ?? false);
}
