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
import { STORY_GROUP_NORMALIZE_TOOL_NAME } from './story-project-hub-layer-prompt-utils';

type ExtractedGroup = {
  readonly conflicts: string;
  readonly dynamics: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly label: string;
  readonly membersSummary: string;
  readonly name: string;
  readonly relationsSummary: string;
  readonly role: string;
  readonly rules: string;
  readonly sourceNodeId: string;
  readonly summary: string;
  readonly type: string;
};

export function parseGroupProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readGroupProfileNormalizationToolCall(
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

function readGroupProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_GROUP_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const groupValue = isUnknownRecord(argumentsValue.group)
    ? argumentsValue.group
    : isUnknownRecord(argumentsValue.faction)
      ? argumentsValue.faction
      : isUnknownRecord(argumentsValue.entity)
        ? argumentsValue.entity
        : argumentsValue;
  const group = readExtractedGroup(groupValue, profileFields, fallbackSourceNodeId, fallbackName);

  if (group === null) {
    return null;
  }

  return {
    attributes: createExtractedGroupAttributes(group, profileFields),
    label: normalizeInlineText(group.label),
    summary:
      normalizeInlineText(group.summary) ||
      truncateStoryMapText(
        normalizeInlineText(group.role || group.dynamics || group.membersSummary || group.extras),
        260,
      ) ||
      'Группа из черновика.',
  };
}

function readExtractedGroup(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): ExtractedGroup | null {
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
    conflicts: readScalarString(value.conflicts) ?? '',
    dynamics: readScalarString(value.dynamics) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: readExtraAttributes({
      isKnownKey: isExtractedGroupKey,
      profileFields,
      value,
    }),
    label,
    membersSummary:
      readScalarString(value.members_summary) ?? readScalarString(value.membersSummary) ?? '',
    name,
    relationsSummary:
      readScalarString(value.relations_summary) ?? readScalarString(value.relationsSummary) ?? '',
    role: readScalarString(value.role) ?? readScalarString(value.function) ?? '',
    rules: readScalarString(value.rules) ?? '',
    sourceNodeId: sourceNodeId || fallbackSourceNodeId,
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
    type: readScalarString(value.type) ?? '',
  };
}

function createExtractedGroupAttributes(
  group: ExtractedGroup,
  profileFields: readonly StoryProfileFieldForParsing[],
): StoryLayerProfileAttributes {
  const attributes: StoryLayerProfileAttributes = {
    name: normalizeInlineText(group.name),
    profileStatus: 'candidate',
    sourceNodeId: normalizeInlineText(group.sourceNodeId),
    storyGroupProfileVersion: 1,
  };
  const fieldEnabled = createProfileFieldEnabledChecker(profileFields);

  if (fieldEnabled('type')) addStringAttribute(attributes, 'type', group.type);
  if (fieldEnabled('members_summary')) {
    addStringAttribute(attributes, 'members_summary', group.membersSummary);
  }
  if (fieldEnabled('role')) addStringAttribute(attributes, 'role', group.role);
  if (fieldEnabled('dynamics')) addStringAttribute(attributes, 'dynamics', group.dynamics);
  if (fieldEnabled('rules')) addStringAttribute(attributes, 'rules', group.rules);
  if (fieldEnabled('conflicts')) addStringAttribute(attributes, 'conflicts', group.conflicts);
  if (fieldEnabled('relations_summary')) {
    addStringAttribute(attributes, 'relations_summary', group.relationsSummary);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', group.extras);

  for (const [key, value] of Object.entries(group.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function isExtractedGroupKey(value: string): boolean {
  return (
    value === 'conflicts' ||
    value === 'dynamics' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'label' ||
    value === 'members_summary' ||
    value === 'membersSummary' ||
    value === 'name' ||
    value === 'profileStatus' ||
    value === 'relations_summary' ||
    value === 'relationsSummary' ||
    value === 'role' ||
    value === 'rules' ||
    value === 'sourceNodeId' ||
    value === 'storyGroupProfileVersion' ||
    value === 'summary' ||
    value === 'type'
  );
}
