export const SCENE_PROFILE_PATCH_TOOL_NAME = 'scene.propose_patch';

export type SceneProfilePatchToolCall = {
  readonly summary: string;
  readonly patch: {
    readonly location?: string;
    readonly locationRefSlug?: string;
    readonly npcAgentRefSlugs?: readonly string[];
    readonly npcAgentsText?: string;
    readonly openingSituation?: string;
    readonly participantRefSlugs?: readonly string[];
    readonly participantsText?: string;
    readonly playerRoleRefSlug?: string | null;
    readonly playerRoleInstructions?: string;
    readonly playerRoleLabel?: string;
    readonly playerRoleMode?: 'character' | 'custom' | 'director' | 'observer';
    readonly possibleDevelopmentsText?: string;
    readonly softLengthNote?: string;
    readonly softLengthValue?: string;
    readonly title?: string;
  };
};

type MutableSceneProfilePatch = {
  -readonly [Key in keyof SceneProfilePatchToolCall['patch']]: SceneProfilePatchToolCall['patch'][Key];
};

export function parseSceneProfilePatchToolCall(content: string): SceneProfilePatchToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const parsed = parseJson(candidate);

    if (!isRecord(parsed) || parsed.tool !== SCENE_PROFILE_PATCH_TOOL_NAME) {
      continue;
    }

    const summary = readString(parsed.summary) ?? 'Предложены правки сцены.';
    const patch: MutableSceneProfilePatch = {};

    assignStringPatch(patch, 'location', parsed.location);
    assignStringPatch(patch, 'locationRefSlug', parsed.locationRefSlug);
    assignStringArrayPatch(patch, 'npcAgentRefSlugs', parsed.npcAgentRefSlugs);
    assignStringPatch(patch, 'npcAgentsText', parsed.npcAgentsText);
    assignStringPatch(patch, 'openingSituation', parsed.openingSituation);
    assignStringArrayPatch(patch, 'participantRefSlugs', parsed.participantRefSlugs);
    assignStringPatch(patch, 'participantsText', parsed.participantsText);
    if (parsed.playerRoleRefSlug === null) {
      patch.playerRoleRefSlug = null;
    } else {
      assignStringPatch(patch, 'playerRoleRefSlug', parsed.playerRoleRefSlug);
    }
    if (patch.playerRoleRefSlug === undefined) {
      if (parsed.playerRoleEntityId === null) {
        patch.playerRoleRefSlug = null;
      } else {
        assignStringPatch(patch, 'playerRoleRefSlug', parsed.playerRoleEntityId);
      }
    }
    assignStringPatch(patch, 'playerRoleInstructions', parsed.playerRoleInstructions);
    assignStringPatch(patch, 'playerRoleLabel', parsed.playerRoleLabel);
    assignRoleModePatch(patch, parsed.playerRoleMode);
    assignStringPatch(patch, 'possibleDevelopmentsText', parsed.possibleDevelopmentsText);
    assignStringPatch(patch, 'softLengthNote', parsed.softLengthNote);
    assignStringPatch(patch, 'softLengthValue', parsed.softLengthValue);
    assignStringPatch(patch, 'title', parsed.title);

    return { summary, patch };
  }

  return null;
}

function readPlayerRoleMode(
  value: unknown,
): SceneProfilePatchToolCall['patch']['playerRoleMode'] {
  if (value === 'character' || value === 'custom' || value === 'director' || value === 'observer') {
    return value;
  }

  return undefined;
}

function assignStringPatch<Key extends keyof SceneProfilePatchToolCall['patch']>(
  patch: MutableSceneProfilePatch,
  key: Key,
  value: unknown,
): void {
  const stringValue = readString(value);

  if (stringValue !== null) {
    patch[key] = stringValue as SceneProfilePatchToolCall['patch'][Key];
  }
}

function assignStringArrayPatch<Key extends keyof SceneProfilePatchToolCall['patch']>(
  patch: MutableSceneProfilePatch,
  key: Key,
  value: unknown,
): void {
  const stringValues = readStringArray(value);

  if (stringValues !== null) {
    patch[key] = stringValues as SceneProfilePatchToolCall['patch'][Key];
  }
}

function assignRoleModePatch(
  patch: MutableSceneProfilePatch,
  value: unknown,
): void {
  const playerRoleMode = readPlayerRoleMode(value);

  if (playerRoleMode !== undefined) {
    patch.playerRoleMode = playerRoleMode;
  }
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
      .flatMap((item) => readStringArrayItem(item))
      .map((item) => item.trim())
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

function readStringArrayItem(value: unknown): readonly string[] {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return [String(value)];
  }

  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
