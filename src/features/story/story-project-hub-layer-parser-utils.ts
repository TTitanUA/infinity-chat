import type { JsonValue } from '@shared/ipc';
import type {
  StoryLayerExtractionCandidate,
  StoryProfileFieldForPrompt,
} from './story-project-hub-layer-prompt-utils';

export type CharacterExtractionCandidate = StoryLayerExtractionCandidate;

export type StoryLayerCandidateToolCall = {
  readonly candidates: readonly CharacterExtractionCandidate[];
  readonly summary: string;
};
export type CharacterCandidateToolCall = StoryLayerCandidateToolCall;
export type LocationCandidateToolCall = StoryLayerCandidateToolCall;
export type GroupCandidateToolCall = StoryLayerCandidateToolCall;
export type CanonCandidateToolCall = StoryLayerCandidateToolCall;
export type StorylineCandidateToolCall = StoryLayerCandidateToolCall;

export type StoryProfileFieldForParsing = StoryProfileFieldForPrompt & {
  readonly storagePath: string;
};

export type NormalizedCharacterProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly label: string;
  readonly summary: string;
};

export type StoryLayerProfileAttributes = Record<string, JsonValue>;

export function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function truncateStoryMapText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1).trimEnd()}…` : value;
}

export function parseJson(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

export function getJsonCandidates(content: string): string[] {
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

export function readExpectedToolCallRecord(
  value: unknown,
  expectedToolName: string,
): Record<string, unknown> | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName === expectedToolName) {
    return value;
  }

  if (isUnknownRecord(value.function)) {
    const functionName = readString(value.function.name);

    if (functionName === expectedToolName) {
      return {
        tool: functionName,
        arguments: value.function.arguments ?? value.arguments ?? value.input ?? value.parameters,
      };
    }
  }

  const wrappedValues = [
    value.tool_call,
    value.toolCall,
    value.call,
    ...(Array.isArray(value.tool_calls) ? value.tool_calls : []),
    ...(Array.isArray(value.toolCalls) ? value.toolCalls : []),
  ];

  for (const wrappedValue of wrappedValues) {
    const toolCallValue = readExpectedToolCallRecord(wrappedValue, expectedToolName);

    if (toolCallValue !== null) {
      return toolCallValue;
    }
  }

  return null;
}

export function readToolArguments(value: Record<string, unknown>): Record<string, unknown> {
  const argumentsValue =
    readToolArgumentRecord(value.arguments) ??
    readToolArgumentRecord(value.input) ??
    readToolArgumentRecord(value.parameters);

  if (argumentsValue !== null) {
    return argumentsValue;
  }

  return value;
}

function readToolArgumentRecord(value: unknown): Record<string, unknown> | null {
  if (isUnknownRecord(value)) {
    return value;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const parsed = parseJson(value);

  return isUnknownRecord(parsed) ? parsed : null;
}

export function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function readScalarString(value: unknown): string | null {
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

export function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeComparableText(value: string): string {
  return normalizeInlineText(value).toLocaleLowerCase('ru-RU');
}

export function createCandidateId(name: string, label: string, index: number): string {
  const seed = normalizeComparableText(label || name)
    .replace(/[^\p{L}\p{N}]+/giu, '-')
    .replace(/^-+|-+$/gu, '');

  return `candidate-${index}-${seed || 'character'}`;
}

export function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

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

  return '';
}

export function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, JsonValue>;
}

export function createProfileFieldEnabledChecker(
  profileFields: readonly StoryProfileFieldForParsing[],
  isCoreKey: (key: string) => boolean = () => false,
): (key: string) => boolean {
  const enabledAttributeKeys = new Set(
    profileFields
      .filter((field) => field.isEnabled && field.storagePath === `attributes.${field.key}`)
      .map((field) => field.key),
  );

  return (key: string): boolean =>
    profileFields.length === 0 || enabledAttributeKeys.has(key) || isCoreKey(key);
}

export function addStringAttribute(
  attributes: Record<string, JsonValue>,
  key: string,
  value: string,
): void {
  const normalized = normalizeInlineText(value);

  if (normalized.length > 0) {
    attributes[key] = normalized;
  }
}

export function readExtraAttributes({
  isKnownKey,
  profileFields,
  value,
}: {
  readonly isKnownKey: (key: string) => boolean;
  readonly profileFields: readonly StoryProfileFieldForParsing[];
  readonly value: Record<string, unknown>;
}): Record<string, string> {
  const extraAttributes: Record<string, string> = {};

  for (const field of profileFields) {
    if (field.storagePath !== `attributes.${field.key}` || isKnownKey(field.key)) {
      continue;
    }

    const fieldValue = readScalarString(value[field.key]);

    if (fieldValue !== null) {
      extraAttributes[field.key] = fieldValue;
    }
  }

  return extraAttributes;
}

export function stripAgeFromVisualTags(value: string, age: string): string {
  const normalizedAge = normalizeComparableText(age);

  return value
    .split(';')
    .map((token) => token.trim())
    .filter((token) => {
      const normalizedToken = normalizeComparableText(token);

      return (
        normalizedToken.length > 0 &&
        normalizedToken !== normalizedAge &&
        !/^(?:около\s+)?\d{1,3}\s*(?:лет|года|год)$/iu.test(normalizedToken)
      );
    })
    .join('; ');
}
