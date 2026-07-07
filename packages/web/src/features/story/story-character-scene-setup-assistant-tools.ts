export const CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME = 'character.propose_scene_setup_patch';
export const CHARACTER_RECALL_TOOL_NAME = 'character.recall_memories';

export type CharacterRecallToolCall = {
  readonly query: string;
};

// Прощающий разбор recall-tool'а: персонаж просит «добрать» воспоминания через РАГ по запросу.
// Тот же приём, что и у patch-tool'а — первый JSON-кандидат с нужным `tool` и непустым `query`.
export function parseCharacterRecallToolCall(content: string): CharacterRecallToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const parsed = parseJson(candidate);

    if (!isRecord(parsed) || parsed.tool !== CHARACTER_RECALL_TOOL_NAME) {
      continue;
    }

    const query = (readString(parsed.query) ?? '').trim();

    if (query.length === 0) {
      return null;
    }

    return { query };
  }

  return null;
}

export type CharacterSceneSetupPatchToolCall = {
  readonly summary: string;
  readonly patch: {
    readonly boundaries?: readonly string[];
    readonly conditions?: readonly string[];
    readonly goals?: readonly string[];
    readonly positionPose?: string;
  };
};

type MutableCharacterSceneSetupPatch = {
  -readonly [Key in keyof CharacterSceneSetupPatchToolCall['patch']]: CharacterSceneSetupPatchToolCall['patch'][Key];
};

// Прощающий разбор tool-call'а персонажа из ответа модели (тот же приём, что и у сценического
// ассистента): берём первый JSON-кандидат с нужным `tool` и собираем плоский patch.
export function parseCharacterSceneSetupPatchToolCall(
  content: string,
): CharacterSceneSetupPatchToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const parsed = parseJson(candidate);

    if (!isRecord(parsed) || parsed.tool !== CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME) {
      continue;
    }

    const summary = readString(parsed.summary) ?? 'Предложена подготовка персонажа.';
    const patch: MutableCharacterSceneSetupPatch = {};

    const goals = readStringArray(parsed.goals);
    if (goals !== null) {
      patch.goals = goals;
    }

    const conditions = readStringArray(parsed.conditions);
    if (conditions !== null) {
      patch.conditions = conditions;
    }

    const positionPose = readString(parsed.positionPose);
    if (positionPose !== null) {
      patch.positionPose = positionPose;
    }

    const boundaries = readStringArray(parsed.boundaries);
    if (boundaries !== null) {
      patch.boundaries = boundaries;
    }

    if (Object.keys(patch).length === 0) {
      return null;
    }

    return { patch, summary };
  }

  return null;
}

function getJsonCandidates(content: string): string[] {
  const trimmed = content.trim();
  const candidates = trimmed.length === 0 ? [] : [trimmed];
  const fencedBlockPattern = /```(?:json)?\s*([\s\S]*?)```/giu;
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

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readStringArray(value: unknown): readonly string[] | null {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => (typeof item === 'string' ? [item.trim()] : []))
      .filter((item, index, items) => item.length > 0 && items.indexOf(item) === index);
  }

  if (typeof value === 'string') {
    return value
      .split(/[\n,]+/gu)
      .map((item) => item.trim())
      .filter((item, index, items) => item.length > 0 && items.indexOf(item) === index);
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
