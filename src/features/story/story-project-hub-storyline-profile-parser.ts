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
  readString,
  readToolArguments,
  truncateStoryMapText,
  type NormalizedCharacterProfile,
  type StoryLayerProfileAttributes,
  type StoryProfileFieldForParsing,
} from './story-project-hub-layer-parser-utils';
import { STORY_STORYLINE_NORMALIZE_TOOL_NAME } from './story-project-hub-layer-prompt-utils';

type ExtractedStoryline = {
  readonly beats: string;
  readonly dramaticQuestion: string;
  readonly engine: string;
  readonly entryPoint: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly label: string;
  readonly name: string;
  readonly relatedEntities: string;
  readonly resolutionOptions: string;
  readonly sourceNodeId: string;
  readonly stakes: string;
  readonly state: string;
  readonly summary: string;
};

export function parseStorylineProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readStorylineProfileNormalizationToolCall(
      parsed,
      profileFields,
      fallbackSourceNodeId,
      fallbackName,
    );

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readStorylineProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_STORYLINE_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const storylineValue = isUnknownRecord(argumentsValue.storyline)
    ? argumentsValue.storyline
    : isUnknownRecord(argumentsValue.quest)
      ? argumentsValue.quest
      : isUnknownRecord(argumentsValue.line)
        ? argumentsValue.line
        : isUnknownRecord(argumentsValue.entity)
          ? argumentsValue.entity
          : argumentsValue;
  const storyline = readExtractedStoryline(
    storylineValue,
    profileFields,
    fallbackSourceNodeId,
    fallbackName,
  );

  if (storyline === null) {
    return null;
  }

  return {
    attributes: createExtractedStorylineAttributes(storyline, profileFields),
    label: normalizeInlineText(storyline.label),
    summary:
      normalizeInlineText(readString(argumentsValue.summary) ?? '') ||
      normalizeInlineText(storyline.summary) ||
      truncateStoryMapText(
        normalizeInlineText(
          storyline.dramaticQuestion || storyline.engine || storyline.stakes || storyline.extras,
        ),
        260,
      ) ||
      'Линия истории из черновика.',
  };
}

function readExtractedStoryline(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): ExtractedStoryline | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const modelName = readScalarString(value.name) ?? readScalarString(value.label) ?? '';
  const name = normalizeInlineText(fallbackName) || modelName;
  const label = name;

  if (name.trim().length === 0) {
    return null;
  }

  const sourceNodeId = normalizeInlineText(fallbackSourceNodeId);

  return {
    beats: readScalarString(value.beats) ?? readScalarString(value.progression) ?? '',
    dramaticQuestion:
      readScalarString(value.dramatic_question) ??
      readScalarString(value.dramaticQuestion) ??
      readScalarString(value.question) ??
      '',
    engine:
      readScalarString(value.engine) ??
      readScalarString(value.conflict) ??
      readScalarString(value.role) ??
      '',
    entryPoint: readScalarString(value.entry_point) ?? readScalarString(value.entryPoint) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: readExtraAttributes({
      isKnownKey: isExtractedStorylineKey,
      profileFields,
      value,
    }),
    label,
    name,
    relatedEntities:
      readScalarString(value.related_entities) ?? readScalarString(value.relatedEntities) ?? '',
    resolutionOptions:
      readScalarString(value.resolution_options) ??
      readScalarString(value.resolutionOptions) ??
      readScalarString(value.resolution_hint) ??
      readScalarString(value.resolutionHint) ??
      '',
    sourceNodeId: sourceNodeId || fallbackSourceNodeId,
    stakes: readScalarString(value.stakes) ?? '',
    state: readScalarString(value.state) ?? readScalarString(value.status) ?? 'черновик',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
  };
}

function createExtractedStorylineAttributes(
  storyline: ExtractedStoryline,
  profileFields: readonly StoryProfileFieldForParsing[],
): StoryLayerProfileAttributes {
  const attributes: StoryLayerProfileAttributes = {
    name: normalizeInlineText(storyline.name),
    profileStatus: 'candidate',
    sourceNodeId: normalizeInlineText(storyline.sourceNodeId),
    storyLineProfileVersion: 2,
  };
  const fieldEnabled = createProfileFieldEnabledChecker(profileFields, isCoreStorylineAttributeKey);

  if (fieldEnabled('dramatic_question')) {
    addStringAttribute(attributes, 'dramatic_question', storyline.dramaticQuestion);
  }
  if (fieldEnabled('engine')) addStringAttribute(attributes, 'engine', storyline.engine);
  if (fieldEnabled('stakes')) addStringAttribute(attributes, 'stakes', storyline.stakes);
  if (fieldEnabled('entry_point')) {
    addStringAttribute(attributes, 'entry_point', storyline.entryPoint);
  }
  if (fieldEnabled('beats')) addStringAttribute(attributes, 'beats', storyline.beats);
  if (fieldEnabled('resolution_options')) {
    addStringAttribute(attributes, 'resolution_options', storyline.resolutionOptions);
  }
  if (fieldEnabled('related_entities')) {
    addStringAttribute(attributes, 'related_entities', storyline.relatedEntities);
  }
  if (fieldEnabled('state')) addStringAttribute(attributes, 'state', storyline.state);
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', storyline.extras);

  for (const [key, value] of Object.entries(storyline.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function isExtractedStorylineKey(value: string): boolean {
  return (
    value === 'beats' ||
    value === 'conflict' ||
    value === 'dramatic_question' ||
    value === 'dramaticQuestion' ||
    value === 'engine' ||
    value === 'entry_point' ||
    value === 'entryPoint' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'label' ||
    value === 'name' ||
    value === 'profileStatus' ||
    value === 'progression' ||
    value === 'question' ||
    value === 'related_entities' ||
    value === 'relatedEntities' ||
    value === 'resolution_options' ||
    value === 'resolutionOptions' ||
    value === 'resolution_hint' ||
    value === 'resolutionHint' ||
    value === 'role' ||
    value === 'sourceNodeId' ||
    value === 'stakes' ||
    value === 'state' ||
    value === 'status' ||
    value === 'storyLineProfileVersion' ||
    value === 'summary'
  );
}

function isCoreStorylineAttributeKey(value: string): boolean {
  return (
    value === 'beats' ||
    value === 'conflict' ||
    value === 'dramatic_question' ||
    value === 'engine' ||
    value === 'entry_point' ||
    value === 'extras' ||
    value === 'progression' ||
    value === 'related_entities' ||
    value === 'resolution_options' ||
    value === 'resolution_hint' ||
    value === 'role' ||
    value === 'stakes' ||
    value === 'state' ||
    value === 'status'
  );
}
