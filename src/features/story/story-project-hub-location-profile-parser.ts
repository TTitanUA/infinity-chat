import {
  addStringAttribute,
  createProfileFieldEnabledChecker,
  getJsonCandidates,
  isUnknownRecord,
  normalizeInlineText,
  parseJson,
  readExpectedToolCallRecord,
  readExtraAttributes,
  readScalarString,
  readToolArguments,
  truncateStoryMapText,
  type NormalizedCharacterProfile,
  type StoryLayerProfileAttributes,
  type StoryProfileFieldForParsing,
} from './story-project-hub-layer-parser-utils';
import { STORY_LOCATION_NORMALIZE_TOOL_NAME } from './story-project-hub-layer-prompt-utils';

type ExtractedLocation = {
  readonly access: string;
  readonly atmosphere: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly function: string;
  readonly geography: string;
  readonly inhabitants: string;
  readonly label: string;
  readonly landmarks: string;
  readonly name: string;
  readonly relationsSummary: string;
  readonly rules: string;
  readonly secrets: string;
  readonly summary: string;
  readonly type: string;
  readonly visual: string;
};

export function parseLocationProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileFieldForParsing[],
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readLocationProfileNormalizationToolCall(parsed, profileFields);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readLocationProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_LOCATION_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const locationValue = isUnknownRecord(argumentsValue.location)
    ? argumentsValue.location
    : isUnknownRecord(argumentsValue.entity)
      ? argumentsValue.entity
      : argumentsValue;
  const location = readExtractedLocation(locationValue, profileFields);

  if (location === null) {
    return null;
  }

  return {
    attributes: createExtractedLocationAttributes(location, profileFields),
    label: normalizeInlineText(location.label),
    summary:
      normalizeInlineText(location.summary) ||
      truncateStoryMapText(
        normalizeInlineText(location.function || location.atmosphere || location.extras),
        260,
      ) ||
      'Локация из черновика.',
  };
}

function readExtractedLocation(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
): ExtractedLocation | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const name = readScalarString(value.name) ?? readScalarString(value.label) ?? '';
  const label = readScalarString(value.label) ?? name;

  if (name.trim().length === 0 || label.trim().length === 0) {
    return null;
  }

  return {
    access: readScalarString(value.access) ?? '',
    atmosphere: readScalarString(value.atmosphere) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: readExtraAttributes({
      isKnownKey: isExtractedLocationKey,
      profileFields,
      value,
    }),
    function: readScalarString(value.function) ?? readScalarString(value.role) ?? '',
    geography: readScalarString(value.geography) ?? '',
    inhabitants: readScalarString(value.inhabitants) ?? '',
    label,
    landmarks: readScalarString(value.landmarks) ?? '',
    name,
    relationsSummary:
      readScalarString(value.relations_summary) ?? readScalarString(value.relationsSummary) ?? '',
    rules: readScalarString(value.rules) ?? '',
    secrets: readScalarString(value.secrets) ?? '',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
    type: readScalarString(value.type) ?? '',
    visual: readScalarString(value.visual) ?? readScalarString(value.appearance) ?? '',
  };
}

function createExtractedLocationAttributes(
  location: ExtractedLocation,
  profileFields: readonly StoryProfileFieldForParsing[],
): StoryLayerProfileAttributes {
  const attributes: StoryLayerProfileAttributes = {
    name: normalizeInlineText(location.name),
    profileStatus: 'candidate',
  };
  const fieldEnabled = createProfileFieldEnabledChecker(profileFields);

  if (fieldEnabled('type')) addStringAttribute(attributes, 'type', location.type);
  if (fieldEnabled('visual')) addStringAttribute(attributes, 'visual', location.visual);
  if (fieldEnabled('atmosphere')) {
    addStringAttribute(attributes, 'atmosphere', location.atmosphere);
  }
  if (fieldEnabled('function')) addStringAttribute(attributes, 'function', location.function);
  if (fieldEnabled('geography')) addStringAttribute(attributes, 'geography', location.geography);
  if (fieldEnabled('landmarks')) addStringAttribute(attributes, 'landmarks', location.landmarks);
  if (fieldEnabled('access')) addStringAttribute(attributes, 'access', location.access);
  if (fieldEnabled('inhabitants')) {
    addStringAttribute(attributes, 'inhabitants', location.inhabitants);
  }
  if (fieldEnabled('secrets')) addStringAttribute(attributes, 'secrets', location.secrets);
  if (fieldEnabled('rules')) addStringAttribute(attributes, 'rules', location.rules);
  if (fieldEnabled('relations_summary')) {
    addStringAttribute(attributes, 'relations_summary', location.relationsSummary);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', location.extras);

  for (const [key, value] of Object.entries(location.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function isExtractedLocationKey(value: string): boolean {
  return (
    value === 'access' ||
    value === 'atmosphere' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'function' ||
    value === 'geography' ||
    value === 'inhabitants' ||
    value === 'label' ||
    value === 'landmarks' ||
    value === 'name' ||
    value === 'relations_summary' ||
    value === 'relationsSummary' ||
    value === 'rules' ||
    value === 'secrets' ||
    value === 'summary' ||
    value === 'type' ||
    value === 'visual'
  );
}
