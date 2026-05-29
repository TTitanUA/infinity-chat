export const DRAFT_PATCH_TOOL_NAME = 'draft.propose_patch';

export type DraftAssistantIntent = 'discuss' | 'patch';

export type DraftAssistantRoute = {
  readonly intent: DraftAssistantIntent;
  readonly instruction: string;
};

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

export function parseDraftAssistantRoute(content: string): DraftAssistantRoute | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const route = readDraftAssistantRoute(parsed);

    if (route !== null) {
      return route;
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

function readDraftAssistantRoute(value: unknown): DraftAssistantRoute | null {
  if (!isRecord(value)) {
    return null;
  }

  const argumentsValue = isRecord(value.arguments)
    ? value.arguments
    : isRecord(value.input)
      ? value.input
      : value;
  const intentValue =
    readString(argumentsValue.intent) ??
    readString(argumentsValue.mode) ??
    readString(argumentsValue.action);
  const intent = normalizeDraftAssistantIntent(intentValue);

  if (intent === null) {
    return null;
  }

  return {
    intent,
    instruction:
      readString(argumentsValue.instruction) ??
      readString(argumentsValue.summary) ??
      readString(argumentsValue.reason) ??
      '',
  };
}

function normalizeDraftAssistantIntent(value: string | null): DraftAssistantIntent | null {
  if (value === null) {
    return null;
  }

  const normalized = value.trim().toLowerCase();

  if (['patch', 'edit', 'rewrite', 'change', 'правка', 'редактировать'].includes(normalized)) {
    return 'patch';
  }

  if (['discuss', 'discussion', 'chat', 'answer', 'обсуждение', 'ответ'].includes(normalized)) {
    return 'discuss';
  }

  return null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
