import {
  createDefaultStoryParameters,
  isStoryParameterGenreNsfw,
  normalizeStoryParameters,
  storyParameterAgencyModeSchema,
  storyParameterDetailLevelSchema,
  storyParameterGenreValues,
  storyParameterPaceValues,
  storyParameterPerspectiveSchema,
  storyParameterRatingSchema,
  storyParameterToneValues,
  type StoryParameters,
} from '@shared/story-settings';

export const STORY_PARAMETERS_PATCH_TOOL_NAME = 'story_parameters.propose_patch';

export type StoryParametersPatch = {
  readonly agencyMode?: StoryParameters['agencyMode'];
  readonly detailLevel?: StoryParameters['detailLevel'];
  readonly genreDynamics?: Partial<StoryParameters['genreDynamics']>;
  readonly genres?: readonly StoryParameters['genres'][number][];
  readonly notes?: string;
  readonly pace?: StoryParameters['pace'];
  readonly perspective?: StoryParameters['perspective'];
  readonly rating?: StoryParameters['rating'];
  readonly toneTags?: readonly StoryParameters['toneTags'][number][];
};

export type StoryParametersPatchToolCall = {
  readonly patch: StoryParametersPatch;
  readonly summary: string;
};

const genreSet = new Set<string>(storyParameterGenreValues);
const toneSet = new Set<string>(storyParameterToneValues);
const paceSet = new Set<string>(storyParameterPaceValues);
const perspectiveSet = new Set<string>(storyParameterPerspectiveSchema.options);
const detailLevelSet = new Set<string>(storyParameterDetailLevelSchema.options);
const agencyModeSet = new Set<string>(storyParameterAgencyModeSchema.options);
const ratingSet = new Set<string>(storyParameterRatingSchema.options);
const genreDynamicsKeys = [
  'baseline',
  'deescalationTriggers',
  'escalationTriggers',
  'latentLayer',
  'narratorRule',
  'upperBound',
] satisfies readonly (keyof StoryParameters['genreDynamics'])[];

export function parseStoryParametersPatchToolCall(
  content: string,
): StoryParametersPatchToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const parsed = parseJson(candidate);
    const toolCall = readStoryParametersPatchToolCall(parsed);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

export function applyStoryParametersPatch(
  currentParameters: StoryParameters,
  patch: StoryParametersPatch,
  isNsfwProject: boolean,
): StoryParameters {
  const mergedParameters = normalizeStoryParameters({
    ...currentParameters,
    ...patch,
    ...(patch.genreDynamics === undefined
      ? {}
      : {
          genreDynamics: {
            ...currentParameters.genreDynamics,
            ...patch.genreDynamics,
          },
        }),
    ...(patch.genres === undefined ? {} : { genres: [...patch.genres] }),
    ...(patch.toneTags === undefined ? {} : { toneTags: [...patch.toneTags] }),
  });

  if (isNsfwProject) {
    return mergedParameters;
  }

  const defaults = createDefaultStoryParameters();
  const genres = mergedParameters.genres.filter((genre) => !isStoryParameterGenreNsfw(genre));

  return {
    ...mergedParameters,
    genres: genres.length > 0 ? genres : defaults.genres,
  };
}

function readStoryParametersPatchToolCall(value: unknown): StoryParametersPatchToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== STORY_PARAMETERS_PATCH_TOOL_NAME) {
    return null;
  }

  const argumentsValue = firstRecord(value.arguments, value.input, value.parameters, value);
  const patchRecord = firstRecord(argumentsValue.patch, argumentsValue.parameters, argumentsValue);
  const patch = readStoryParametersPatch(patchRecord);

  if (patch === null) {
    return null;
  }

  return {
    patch,
    summary:
      readString(argumentsValue.summary) ??
      readString(patchRecord.summary) ??
      'Предложены параметры истории.',
  };
}

function readStoryParametersPatch(value: Record<string, unknown>): StoryParametersPatch | null {
  const patch: MutableStoryParametersPatch = {};
  const genres = readEnumList(value.genres, genreSet, 8);
  const toneTags = readEnumList(value.toneTags, toneSet, 8);
  const pace = readEnumValue(value.pace, paceSet);
  const perspective = readEnumValue(value.perspective, perspectiveSet);
  const detailLevel = readEnumValue(value.detailLevel, detailLevelSet);
  const agencyMode = readEnumValue(value.agencyMode, agencyModeSet);
  const rating = readEnumValue(value.rating, ratingSet);
  const genreDynamics = readGenreDynamicsPatch(value.genreDynamics);
  const notes = readTrimmedString(value.notes, 5000);

  if (genres !== undefined) {
    patch.genres = genres as StoryParameters['genres'];
  }

  if (toneTags !== undefined) {
    patch.toneTags = toneTags as StoryParameters['toneTags'];
  }

  if (pace !== undefined) {
    patch.pace = pace as StoryParameters['pace'];
  }

  if (perspective !== undefined) {
    patch.perspective = perspective as StoryParameters['perspective'];
  }

  if (detailLevel !== undefined) {
    patch.detailLevel = detailLevel as StoryParameters['detailLevel'];
  }

  if (agencyMode !== undefined) {
    patch.agencyMode = agencyMode as StoryParameters['agencyMode'];
  }

  if (rating !== undefined) {
    patch.rating = rating as StoryParameters['rating'];
  }

  if (genreDynamics !== undefined) {
    patch.genreDynamics = genreDynamics;
  }

  if (notes !== undefined) {
    patch.notes = notes;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

type MutableStoryParametersPatch = {
  -readonly [Key in keyof StoryParametersPatch]: StoryParametersPatch[Key];
};

function readGenreDynamicsPatch(
  value: unknown,
): Partial<StoryParameters['genreDynamics']> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const patch: Partial<Record<keyof StoryParameters['genreDynamics'], string>> = {};

  for (const key of genreDynamicsKeys) {
    const fieldValue = readTrimmedString(value[key], 2000);

    if (fieldValue !== undefined) {
      patch[key] = fieldValue;
    }
  }

  return Object.keys(patch).length > 0 ? patch : undefined;
}

function readEnumList(
  value: unknown,
  allowedValues: ReadonlySet<string>,
  maxItems: number,
): readonly string[] | undefined {
  const rawItems =
    typeof value === 'string'
      ? value.split(/[,;\n]/gu)
      : Array.isArray(value)
        ? value
        : [];
  const selected = uniqueNonEmpty(
    rawItems
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => allowedValues.has(item)),
  ).slice(0, maxItems);

  return selected.length > 0 ? selected : undefined;
}

function readEnumValue(value: unknown, allowedValues: ReadonlySet<string>): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();

  return allowedValues.has(normalized) ? normalized : undefined;
}

function readTrimmedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();

  return normalized.length > 0 ? normalized.slice(0, maxLength) : undefined;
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

function firstRecord(...values: readonly unknown[]): Record<string, unknown> {
  return values.find(isRecord) ?? {};
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
