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
import { STORY_CANON_NORMALIZE_TOOL_NAME } from './story-project-hub-layer-prompt-utils';

type ExtractedCanonFact = {
  readonly contradictions: string;
  readonly evidence: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly fact: string;
  readonly implications: string;
  readonly label: string;
  readonly name: string;
  readonly scope: string;
  readonly source: string;
  readonly sourceNodeId: string;
  readonly status: string;
  readonly summary: string;
};

export function parseCanonProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCanonProfileNormalizationToolCall(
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

function readCanonProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_CANON_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const factValue = isUnknownRecord(argumentsValue.fact)
    ? argumentsValue.fact
    : isUnknownRecord(argumentsValue.rule)
      ? argumentsValue.rule
      : isUnknownRecord(argumentsValue.entity)
        ? argumentsValue.entity
        : argumentsValue;
  const fact = readExtractedCanonFact(factValue, profileFields, fallbackSourceNodeId, fallbackName);

  if (fact === null) {
    return null;
  }

  return {
    attributes: createExtractedCanonAttributes(fact, profileFields),
    label: normalizeInlineText(fact.label),
    summary:
      normalizeInlineText(fact.summary) ||
      truncateStoryMapText(
        normalizeInlineText(fact.fact || fact.implications || fact.extras),
        260,
      ) ||
      'Факт канона из черновика.',
  };
}

function readExtractedCanonFact(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): ExtractedCanonFact | null {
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
    contradictions: readScalarString(value.contradictions) ?? '',
    evidence: readScalarString(value.evidence) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: readExtraAttributes({
      isKnownKey: isExtractedCanonKey,
      profileFields,
      value,
    }),
    fact: readScalarString(value.fact) ?? readScalarString(value.rule) ?? '',
    implications: readScalarString(value.implications) ?? '',
    label,
    name,
    scope: readScalarString(value.scope) ?? '',
    source: readScalarString(value.source) ?? '',
    sourceNodeId: sourceNodeId || fallbackSourceNodeId,
    status: readScalarString(value.status) ?? 'принято',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
  };
}

function createExtractedCanonAttributes(
  fact: ExtractedCanonFact,
  profileFields: readonly StoryProfileFieldForParsing[],
): StoryLayerProfileAttributes {
  const attributes: StoryLayerProfileAttributes = {
    name: normalizeInlineText(fact.name),
    profileStatus: 'candidate',
    sourceNodeId: normalizeInlineText(fact.sourceNodeId),
    storyCanonProfileVersion: 1,
  };
  const fieldEnabled = createProfileFieldEnabledChecker(profileFields);

  if (fieldEnabled('fact')) addStringAttribute(attributes, 'fact', fact.fact);
  if (fieldEnabled('status')) addStringAttribute(attributes, 'status', fact.status);
  if (fieldEnabled('scope')) addStringAttribute(attributes, 'scope', fact.scope);
  if (fieldEnabled('source')) addStringAttribute(attributes, 'source', fact.source);
  if (fieldEnabled('evidence')) addStringAttribute(attributes, 'evidence', fact.evidence);
  if (fieldEnabled('implications')) {
    addStringAttribute(attributes, 'implications', fact.implications);
  }
  if (fieldEnabled('contradictions')) {
    addStringAttribute(attributes, 'contradictions', fact.contradictions);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', fact.extras);

  for (const [key, value] of Object.entries(fact.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function isExtractedCanonKey(value: string): boolean {
  return (
    value === 'contradictions' ||
    value === 'evidence' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'fact' ||
    value === 'implications' ||
    value === 'label' ||
    value === 'name' ||
    value === 'profileStatus' ||
    value === 'scope' ||
    value === 'source' ||
    value === 'sourceNodeId' ||
    value === 'status' ||
    value === 'storyCanonProfileVersion' ||
    value === 'summary'
  );
}
