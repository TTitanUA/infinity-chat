/**
 * Defensive JSON-object extraction from a (possibly chatty) local-model reply.
 * Tries fenced ```json blocks, the raw text, then the outermost `{…}` slice.
 * Shared by the v2 LLM stages (planner, NPC agents, extract) so each parses the same way.
 */
export function extractStoryJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/iu)?.[1]?.trim();
  const firstBraceIndex = trimmed.indexOf('{');
  const lastBraceIndex = trimmed.lastIndexOf('}');
  const braced =
    firstBraceIndex >= 0 && lastBraceIndex > firstBraceIndex
      ? trimmed.slice(firstBraceIndex, lastBraceIndex + 1)
      : undefined;
  const candidates = [fenced, trimmed, braced].filter(
    (candidate): candidate is string => candidate !== undefined && candidate.length > 0,
  );

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next extraction strategy.
    }
  }

  return null;
}
