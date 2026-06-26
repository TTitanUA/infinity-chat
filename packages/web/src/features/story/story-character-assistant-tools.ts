export const CHARACTER_PROFILE_PATCH_TOOL_NAME = 'character.propose_profile_patch';
export const CHARACTER_AGENT_PATCH_TOOL_NAME = 'character.propose_agent_patch';
export const CHARACTER_BELIEF_PATCH_TOOL_NAME = 'character.propose_belief_patch';
export const CHARACTER_CONTEXT_REQUEST_TOOL_NAME = 'character.request_context';

const CHARACTER_PROFILE_PATCH_FIELD_KEYS = [
  'appearance',
  'age',
  'clothing',
  'personality',
  'manners',
  'gender',
  'role',
  'goals',
  'fears',
  'relations_summary',
  'extras',
] as const;

export type CharacterFieldVisibility = 'public' | 'private';

export type CharacterProfilePatch = {
  readonly description?: string;
  readonly importance?: string;
  readonly name?: string;
  readonly profile?: Readonly<Record<string, string>>;
  // Ф6: per-attribute видимость, которую ассистент может предложить вместе со значениями (T1).
  // Раньше ассистент управлял только видимостью сущности целиком — свежий секрет оставался public.
  readonly fieldVisibility?: Readonly<Record<string, CharacterFieldVisibility>>;
  readonly status?: string;
  readonly visibility?: string;
};

export type CharacterProfilePatchToolCall = {
  readonly patch: CharacterProfilePatch;
  readonly summary: string;
};

export type CharacterAgentPatch = {
  readonly boundaries?: string;
  readonly displayName?: string;
  readonly enabled?: boolean;
  readonly goals?: string;
};

export type CharacterAgentPatchToolCall = {
  readonly patch: CharacterAgentPatch;
  readonly summary: string;
};

/**
 * Ф6: a T3 belief this character (holder) holds ABOUT another entity (target). Distinct tool from
 * the T1 profile patch so the tier is explicit. `target` is the other entity's ref/name (resolved
 * to an id by the screen). `aboutAttribute` optionally pins the belief to a target attribute so it
 * is verdicted vs truth; `belief` content is independent of truth (may be false). Empty belief
 * clears it.
 */
export type CharacterBeliefPatchToolCall = {
  readonly aboutAttribute: string | null;
  readonly belief: string;
  readonly confidence: number | null;
  readonly summary: string;
  readonly target: string;
};

export function parseCharacterBeliefPatchToolCall(
  content: string,
): CharacterBeliefPatchToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const toolCall = readCharacterBeliefPatchToolCall(parseJson(candidate));

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readCharacterBeliefPatchToolCall(value: unknown): CharacterBeliefPatchToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== CHARACTER_BELIEF_PATCH_TOOL_NAME) {
    return null;
  }

  const argumentsValue = isRecord(value.arguments)
    ? value.arguments
    : isRecord(value.input)
      ? value.input
      : value;
  const patchValue = isRecord(argumentsValue.patch) ? argumentsValue.patch : argumentsValue;
  const target =
    readScalarString(patchValue.target) ??
    readScalarString(patchValue.targetRef) ??
    readScalarString(patchValue.about);
  const belief =
    readScalarString(patchValue.belief) ??
    readScalarString(patchValue.summary) ??
    readScalarString(patchValue.text);
  const summary = readString(argumentsValue.summary) ?? readString(patchValue.summary);

  if (target === null || target.trim().length === 0 || belief === null) {
    return null;
  }

  const aboutAttribute =
    readScalarString(patchValue.aboutAttribute) ?? readScalarString(patchValue.attributeKey);
  const confidence = readNumber(patchValue.confidence);

  return {
    aboutAttribute: aboutAttribute === null || aboutAttribute.trim().length === 0 ? null : aboutAttribute.trim(),
    belief,
    confidence,
    summary: summary ?? `Убеждение о ${target.trim()}.`,
    target: target.trim(),
  };
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.replace(',', '.'));

    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/**
 * On-demand context request. The base character prompt stays small (good for the local model) and
 * carries only a compact roster of other entities; when the assistant needs the project draft or
 * the full details of specific entities, it emits this tool call and the drawer fetches + feeds the
 * data back as a follow-up message. `allEntities` is the "give me everything" shortcut (`*`/`all`).
 */
export type CharacterContextRequestToolCall = {
  readonly allEntities: boolean;
  readonly draft: boolean;
  readonly entities: readonly string[];
  readonly summary: string;
};

export function parseCharacterContextRequestToolCall(
  content: string,
): CharacterContextRequestToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const toolCall = readCharacterContextRequestToolCall(parseJson(candidate));

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readCharacterContextRequestToolCall(
  value: unknown,
): CharacterContextRequestToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== CHARACTER_CONTEXT_REQUEST_TOOL_NAME) {
    return null;
  }

  const argumentsValue = isRecord(value.arguments)
    ? value.arguments
    : isRecord(value.input)
      ? value.input
      : value;
  const draft = readBoolean(argumentsValue.draft) === true;
  const rawEntities = readEntityRefList(argumentsValue.entities);
  const allEntities = rawEntities.some((entity) => isAllEntitiesToken(entity));
  const entities = rawEntities.filter((entity) => !isAllEntitiesToken(entity));

  if (!draft && !allEntities && entities.length === 0) {
    return null;
  }

  return {
    allEntities,
    draft,
    entities,
    summary: readString(argumentsValue.summary) ?? readString(value.summary) ?? 'Запрос контекста.',
  };
}

function readEntityRefList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    return value
      .split(/[,;\n]/u)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function isAllEntitiesToken(value: string): boolean {
  const normalized = value.trim().toLocaleLowerCase('ru-RU');

  return normalized === '*' || normalized === 'all' || normalized === 'все';
}

export function parseCharacterProfilePatchToolCall(
  content: string,
): CharacterProfilePatchToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCharacterProfilePatchToolCall(parsed);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

export function parseCharacterAgentPatchToolCall(
  content: string,
): CharacterAgentPatchToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCharacterAgentPatchToolCall(parsed);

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

function readCharacterProfilePatchToolCall(value: unknown): CharacterProfilePatchToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== CHARACTER_PROFILE_PATCH_TOOL_NAME) {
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
    readString(patchValue.characterSummary) ??
    readString(patchValue.summaryText);
  const importance = readScalarString(patchValue.importance);
  const name = readString(patchValue.name);
  const status = readString(patchValue.status) ?? readString(patchValue.profileStatus);
  const visibility = readString(patchValue.visibility);
  const fieldVisibility = readFieldVisibilityMap(patchValue);
  const patch: CharacterProfilePatch = {
    ...(description === null ? {} : { description }),
    ...(importance === null ? {} : { importance }),
    ...(name === null ? {} : { name }),
    ...(Object.keys(profileRecord).length === 0 ? {} : { profile: profileRecord }),
    ...(fieldVisibility === null ? {} : { fieldVisibility }),
    ...(status === null ? {} : { status }),
    ...(visibility === null ? {} : { visibility }),
  };

  if (
    patch.description === undefined &&
    patch.importance === undefined &&
    patch.name === undefined &&
    patch.profile === undefined &&
    patch.fieldVisibility === undefined &&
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

function readCharacterAgentPatchToolCall(value: unknown): CharacterAgentPatchToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== CHARACTER_AGENT_PATCH_TOOL_NAME) {
    return null;
  }

  const argumentsValue = isRecord(value.arguments)
    ? value.arguments
    : isRecord(value.input)
      ? value.input
      : value;
  const patchValue = isRecord(argumentsValue.patch)
    ? argumentsValue.patch
    : isRecord(argumentsValue.agentPatch)
      ? argumentsValue.agentPatch
      : argumentsValue;
  const summary = readString(argumentsValue.summary) ?? readString(patchValue.summary);

  if (summary === null) {
    return null;
  }

  const boundaries =
    readListText(patchValue.boundaries) ?? readListText(patchValue.boundariesText);
  const displayName =
    readScalarString(patchValue.displayName) ?? readScalarString(patchValue.display_name);
  const enabled = readBoolean(patchValue.enabled);
  const goals = readListText(patchValue.goals) ?? readListText(patchValue.goalsText);
  const patch: CharacterAgentPatch = {
    ...(boundaries === null ? {} : { boundaries }),
    ...(displayName === null ? {} : { displayName }),
    ...(enabled === null ? {} : { enabled }),
    ...(goals === null ? {} : { goals }),
  };

  if (
    patch.boundaries === undefined &&
    patch.displayName === undefined &&
    patch.enabled === undefined &&
    patch.goals === undefined
  ) {
    return null;
  }

  return {
    patch,
    summary,
  };
}

// Ф6: читаем карту per-field видимости из патча. Принимаем `fieldVisibility`/`visibilityByField`/
// `field_visibility` (nested-объект ключ→public|private) ИЛИ массив ключей под `privateFields`/
// `publicFields` как удобный для модели альтернативный формат. Неузнанные значения отбрасываем.
function readFieldVisibilityMap(
  patchValue: Record<string, unknown>,
): Record<string, CharacterFieldVisibility> | null {
  const result: Record<string, CharacterFieldVisibility> = {};
  const mapSource =
    (isRecord(patchValue.fieldVisibility) && patchValue.fieldVisibility) ||
    (isRecord(patchValue.visibilityByField) && patchValue.visibilityByField) ||
    (isRecord(patchValue.field_visibility) && patchValue.field_visibility) ||
    null;

  if (mapSource !== null) {
    for (const [key, value] of Object.entries(mapSource)) {
      const normalized = normalizeFieldVisibility(value);

      if (normalized !== null && isProfileFieldKeyLike(key)) {
        result[key] = normalized;
      }
    }
  }

  for (const key of readEntityRefList(patchValue.privateFields)) {
    if (isProfileFieldKeyLike(key)) {
      result[key] = 'private';
    }
  }

  for (const key of readEntityRefList(patchValue.publicFields)) {
    if (isProfileFieldKeyLike(key)) {
      result[key] = 'public';
    }
  }

  return Object.keys(result).length === 0 ? null : result;
}

function normalizeFieldVisibility(value: unknown): CharacterFieldVisibility | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().toLocaleLowerCase('ru-RU');

  if (['private', 'приватно', 'скрыто', 'секрет', 'hidden'].includes(normalized)) {
    return 'private';
  }

  if (['public', 'публично', 'видно', 'открыто', 'visible'].includes(normalized)) {
    return 'public';
  }

  return null;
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
    'characterSummary',
    'description',
    'fields',
    'fieldVisibility',
    'field_visibility',
    'importance',
    'input',
    'name',
    'patch',
    'privateFields',
    'profile',
    'profilePatch',
    'profileStatus',
    'publicFields',
    'status',
    'summary',
    'summaryText',
    'tool',
    'visibility',
    'visibilityByField',
  ]);

  CHARACTER_PROFILE_PATCH_FIELD_KEYS.forEach((key) => {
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

function readListText(value: unknown): string | null {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('\n');
  }

  return readScalarString(value);
}

function readBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLocaleLowerCase('ru-RU');

    if (['true', '1', 'yes', 'да', 'включен', 'включить'].includes(normalized)) {
      return true;
    }

    if (['false', '0', 'no', 'нет', 'выключен', 'выключить'].includes(normalized)) {
      return false;
    }
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProfileFieldKeyLike(value: string): boolean {
  return /^[a-z][a-z0-9_]*$/u.test(value);
}
