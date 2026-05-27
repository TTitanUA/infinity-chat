export const DRAFT_PATCH_TOOL_NAME = 'draft.propose_patch';

export type DraftAssistantMode = 'discuss' | 'edit';

export type DraftPatchToolCall = {
  readonly revisedMarkdown: string;
  readonly summary: string;
};

export function parseDraftPatchToolCall(content: string): DraftPatchToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readDraftPatchToolCall(parsed);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function getJsonCandidates(content: string): string[] {
  const trimmed = content.trim();
  const candidates = trimmed.length === 0 ? [] : [trimmed];
  const fencedBlockPattern = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fencedBlock = fencedBlockPattern.exec(content);

  while (fencedBlock !== null) {
    const fencedJson = fencedBlock[1];

    if (fencedJson !== undefined) {
      candidates.push(fencedJson.trim());
    }

    fencedBlock = fencedBlockPattern.exec(content);
  }

  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(content.slice(firstBrace, lastBrace + 1));
  }

  return candidates;
}

function parseJson(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function readDraftPatchToolCall(value: unknown): DraftPatchToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== DRAFT_PATCH_TOOL_NAME) {
    return null;
  }

  const argumentsValue = isRecord(value.arguments)
    ? value.arguments
    : isRecord(value.input)
      ? value.input
      : value;
  const summary = readString(argumentsValue.summary);
  const revisedMarkdown =
    readString(argumentsValue.revisedMarkdown) ?? readString(argumentsValue.markdown);

  if (summary === null || revisedMarkdown === null) {
    return null;
  }

  return {
    revisedMarkdown,
    summary,
  };
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
