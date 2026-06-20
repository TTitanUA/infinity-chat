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
  stripAgeFromVisualTags,
  truncateStoryMapText,
  type NormalizedCharacterProfile,
  type StoryLayerProfileAttributes,
  type StoryProfileFieldForParsing,
} from './story-project-hub-layer-parser-utils';
import { normalizeCharacterGenderInput } from './story-character-profile-model';
import { STORY_CHARACTER_NORMALIZE_TOOL_NAME } from './story-project-hub-layer-prompt-utils';

type ExtractedCharacter = {
  readonly age: string;
  readonly appearance: string;
  readonly clothing: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly fears: string;
  readonly gender: string;
  readonly goals: string;
  readonly label: string;
  readonly manners: string;
  readonly name: string;
  readonly personality: string;
  readonly relationsSummary: string;
  readonly role: string;
  readonly summary: string;
};

export function parseCharacterProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileFieldForParsing[],
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCharacterProfileNormalizationToolCall(parsed, profileFields);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readCharacterProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_CHARACTER_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const characterValue = isUnknownRecord(argumentsValue.character)
    ? argumentsValue.character
    : isUnknownRecord(argumentsValue.entity)
      ? argumentsValue.entity
      : argumentsValue;
  const character = readExtractedCharacter(characterValue, profileFields);

  if (character === null) {
    return null;
  }

  return {
    attributes: createExtractedCharacterAttributes(character, profileFields),
    // Единое поле идентичности: в кодекс пишем имя персонажа (роль-дескриптор живёт в attributes.role
    // и описании). Фолбэк на label — на случай, если модель не выдала name.
    label: normalizeInlineText(character.name) || normalizeInlineText(character.label),
    summary:
      normalizeInlineText(character.summary) ||
      truncateStoryMapText(
        normalizeInlineText(character.role || character.personality || character.extras),
        260,
      ) ||
      'Кандидат из черновика.',
  };
}

function readExtractedCharacter(
  value: unknown,
  profileFields: readonly StoryProfileFieldForParsing[],
): ExtractedCharacter | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const name = readScalarString(value.name) ?? readScalarString(value.label) ?? '';
  const label = readScalarString(value.label) ?? name;

  if (name.trim().length === 0 || label.trim().length === 0) {
    return null;
  }

  const age = readScalarString(value.age) ?? '';

  return {
    age,
    appearance: stripAgeFromVisualTags(readScalarString(value.appearance) ?? '', age),
    clothing: readScalarString(value.clothing) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: readExtraAttributes({
      isKnownKey: isExtractedCharacterKey,
      profileFields,
      value,
    }),
    fears: readScalarString(value.fears) ?? '',
    gender: readScalarString(value.gender) ?? '',
    goals: readScalarString(value.goals) ?? '',
    label,
    manners: readScalarString(value.manners) ?? '',
    name,
    personality: readScalarString(value.personality) ?? '',
    relationsSummary:
      readScalarString(value.relations_summary) ?? readScalarString(value.relationsSummary) ?? '',
    role: readScalarString(value.role) ?? '',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
  };
}

function createExtractedCharacterAttributes(
  character: ExtractedCharacter,
  profileFields: readonly StoryProfileFieldForParsing[],
): StoryLayerProfileAttributes {
  const attributes: StoryLayerProfileAttributes = {
    name: normalizeInlineText(character.name),
    profileStatus: 'candidate',
  };
  const fieldEnabled = createProfileFieldEnabledChecker(profileFields, isCoreCharacterAttributeKey);

  if (fieldEnabled('age')) addStringAttribute(attributes, 'age', character.age);
  if (fieldEnabled('gender')) {
    addCharacterGenderAttribute(attributes, character.gender);
  }
  if (fieldEnabled('role')) addStringAttribute(attributes, 'role', character.role);
  if (fieldEnabled('appearance')) {
    addStringAttribute(attributes, 'appearance', character.appearance);
  }
  if (fieldEnabled('clothing')) addStringAttribute(attributes, 'clothing', character.clothing);
  if (fieldEnabled('personality')) {
    addStringAttribute(attributes, 'personality', character.personality);
  }
  if (fieldEnabled('manners')) addStringAttribute(attributes, 'manners', character.manners);
  if (fieldEnabled('goals')) addStringAttribute(attributes, 'goals', character.goals);
  if (fieldEnabled('fears')) addStringAttribute(attributes, 'fears', character.fears);
  if (fieldEnabled('relations_summary')) {
    addStringAttribute(attributes, 'relations_summary', character.relationsSummary);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', character.extras);

  for (const [key, value] of Object.entries(character.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function addCharacterGenderAttribute(
  attributes: StoryLayerProfileAttributes,
  value: string,
): void {
  if (normalizeInlineText(value).length === 0) {
    return;
  }

  attributes.gender = normalizeCharacterGenderInput(value);
}

function isCoreCharacterAttributeKey(value: string): boolean {
  return value === 'gender';
}

function isExtractedCharacterKey(value: string): boolean {
  return (
    value === 'age' ||
    value === 'appearance' ||
    value === 'clothing' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'fears' ||
    value === 'gender' ||
    value === 'goals' ||
    value === 'label' ||
    value === 'manners' ||
    value === 'name' ||
    value === 'personality' ||
    value === 'relations_summary' ||
    value === 'relationsSummary' ||
    value === 'role' ||
    value === 'summary'
  );
}
