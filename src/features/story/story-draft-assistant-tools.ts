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

export function inferExplicitDraftPatchRoute(content: string): DraftAssistantRoute | null {
  const instruction = content.trim();

  if (instruction.length === 0 || isLikelyDiscussionRequest(instruction)) {
    return null;
  }

  const normalized = normalizeRouteText(instruction);
  const tokens = tokenizeRouteText(normalized);
  const hasPatchVerb = tokens.some((token) => explicitPatchVerbs.has(token));
  const hasDraftTarget = tokens.some((token) => explicitPatchTargets.has(token));

  if (!hasPatchVerb || !hasDraftTarget) {
    return null;
  }

  return {
    intent: 'patch',
    instruction,
  };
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

function isLikelyDiscussionRequest(content: string): boolean {
  const normalized = normalizeRouteText(content);
  const firstToken = tokenizeRouteText(normalized)[0] ?? '';

  return (
    discussionLeadTokens.has(firstToken) ||
    normalized.includes('можно ли') ||
    normalized.includes('что думаешь') ||
    normalized.includes('посоветуй') ||
    normalized.includes('предложи варианты') ||
    normalized.includes('оцени') ||
    normalized.includes('объясни') ||
    normalized.includes('стоит ли') ||
    normalized.includes('надо ли')
  );
}

function normalizeRouteText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim().toLowerCase();
}

function tokenizeRouteText(value: string): string[] {
  return value.split(/[^\p{L}\p{N}_-]+/u).filter(Boolean);
}

const explicitPatchVerbs = new Set([
  'добавь',
  'добавить',
  'дополни',
  'дополнить',
  'доработай',
  'доработать',
  'исправь',
  'исправить',
  'обнови',
  'обновить',
  'отредактируй',
  'перепиши',
  'переписать',
  'переработай',
  'переработать',
  'переформатируй',
  'расширь',
  'расширить',
  'сократи',
  'сократить',
  'структурируй',
  'структурировать',
  'убери',
  'удали',
  'удалить',
  'улучши',
  'улучшить',
]);

const explicitPatchTargets = new Set([
  'markdown',
  'абзац',
  'главу',
  'главы',
  'канвас',
  'опечатки',
  'орфографию',
  'ошибки',
  'пунктуацию',
  'раздел',
  'сцену',
  'сцены',
  'стиль',
  'текст',
  'указания',
  'указаниям',
  'установки',
  'установкам',
  'финал',
  'черновик',
  'черновика',
  'черновике',
]);

const discussionLeadTokens = new Set(['как', 'какие', 'какой', 'какую', 'почему']);

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
