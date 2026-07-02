import type { ProviderChatMessage } from '@main/providers/types';

/**
 * What an LLM stage actually sent and received this turn — for the turn trace / debug view.
 * Captured by planner and NPC agents so the author can see the concrete per-agent data.
 *
 * `model` — фактические provider/model этого вызова (Ф1 model roles): стадия могла говорить своей
 * ролевой моделью, а не моделью проекта, поэтому трасса несёт её явно, а не читает из общего плана
 * хода. Omit допустим только для мест, которые ещё не прокинули стадийный вызов (переходный период).
 */
export type StoryStageTrace = {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly rawResponse: string;
  readonly model?: { readonly providerId: string; readonly model: string };
};

export function toStoryStageTrace(
  messages: readonly ProviderChatMessage[],
  rawResponse: string,
  model?: { readonly providerId: string; readonly model: string },
): StoryStageTrace {
  return {
    systemPrompt: messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n---\n'),
    userPrompt:
      messages
        .filter((message) => message.role === 'user')
        .map((message) => message.content)
        .join('\n---\n') || '',
    rawResponse,
    ...(model === undefined ? {} : { model }),
  };
}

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
