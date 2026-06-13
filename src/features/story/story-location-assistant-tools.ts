export const LOCATION_PROFILE_PATCH_TOOL_NAME = 'location.propose_profile_patch';

const LOCATION_PROFILE_PATCH_FIELD_KEYS = [
  'type',
  'visual',
  'atmosphere',
  'function',
  'geography',
  'landmarks',
  'access',
  'inhabitants',
  'secrets',
  'rules',
  'relations_summary',
  'extras',
] as const;

export type LocationProfilePatch = {
  readonly description?: string;
  readonly name?: string;
  readonly profile?: Readonly<Record<string, string>>;
  readonly status?: string;
  readonly visibility?: string;
};

export type LocationProfilePatchToolCall = {
  readonly patch: LocationProfilePatch;
  readonly summary: string;
};

export function parseLocationProfilePatchToolCall(
  content: string,
): LocationProfilePatchToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readLocationProfilePatchToolCall(parsed);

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

function readLocationProfilePatchToolCall(value: unknown): LocationProfilePatchToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== LOCATION_PROFILE_PATCH_TOOL_NAME) {
    return null;
  }

  const argumentsValue = isRecord(value.arguments)
    ? value.arguments
    : isRecord(value.input)
      ? value.input
      : value;
  const patchValue = isRecord(argumentsValue.patch)
    ? argumentsValue.patch
    : isRecord(argumentsValue.profilePatch)
      ? argumentsValue.profilePatch
      : argumentsValue;
  const summary = readString(argumentsValue.summary) ?? readString(patchValue.summary);

  if (summary === null) {
    return null;
  }

  const profileRecord = readProfileRecordFromPatch(patchValue);
  const description =
    readString(patchValue.description) ??
    readString(patchValue.locationSummary) ??
    readString(patchValue.summaryText);
  const name = readString(patchValue.name);
  const status = readString(patchValue.status) ?? readString(patchValue.profileStatus);
  const visibility = readString(patchValue.visibility);
  const patch: LocationProfilePatch = {
    ...(description === null ? {} : { description }),
    ...(name === null ? {} : { name }),
    ...(Object.keys(profileRecord).length === 0 ? {} : { profile: profileRecord }),
    ...(status === null ? {} : { status }),
    ...(visibility === null ? {} : { visibility }),
  };

  if (
    patch.description === undefined &&
    patch.name === undefined &&
    patch.profile === undefined &&
    patch.status === undefined &&
    patch.visibility === undefined
  ) {
    return null;
  }

  return {
    patch,
    summary,
  };
}

function readProfileRecordFromPatch(patchValue: Record<string, unknown>): Record<string, string> {
  const profile: Record<string, string> = {};
  const nestedSources = [
    isRecord(patchValue.profile) ? patchValue.profile : null,
    isRecord(patchValue.attributes) ? patchValue.attributes : null,
    isRecord(patchValue.fields) ? patchValue.fields : null,
  ];

  nestedSources.forEach((source) => {
    if (source !== null) {
      Object.assign(profile, readProfileRecord(source));
    }
  });
  Object.assign(profile, readDirectProfileFields(patchValue));

  return profile;
}

function readDirectProfileFields(record: Record<string, unknown>): Record<string, string> {
  const profile: Record<string, string> = {};
  const reservedKeys = new Set([
    'arguments',
    'description',
    'fields',
    'input',
    'locationSummary',
    'name',
    'patch',
    'profile',
    'profilePatch',
    'profileStatus',
    'status',
    'summary',
    'summaryText',
    'tool',
    'visibility',
  ]);

  LOCATION_PROFILE_PATCH_FIELD_KEYS.forEach((key) => {
    const value = readScalarString(record[key]);

    if (value !== null) {
      profile[key] = value;
    }
  });
  Object.entries(record).forEach(([key, value]) => {
    if (reservedKeys.has(key) || !isProfileFieldKeyLike(key)) {
      return;
    }

    const fieldValue = readScalarString(value);

    if (fieldValue !== null) {
      profile[key] = fieldValue;
    }
  });

  return profile;
}

function readProfileRecord(record: Record<string, unknown>): Record<string, string> {
  const profile: Record<string, string> = {};

  Object.entries(record).forEach(([key, value]) => {
    const fieldValue = readScalarString(value);

    if (fieldValue !== null) {
      profile[key] = fieldValue;
    }
  });

  return profile;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readScalarString(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProfileFieldKeyLike(value: string): boolean {
  return /^[a-z][a-z0-9_]*$/u.test(value);
}
