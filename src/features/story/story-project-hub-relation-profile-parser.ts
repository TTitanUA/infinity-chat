import type { JsonValue } from '@shared/ipc';
import {
  addStringAttribute,
  getJsonCandidates,
  isUnknownRecord,
  normalizeInlineText,
  parseJson,
  readExpectedToolCallRecord,
  readScalarString,
  readToolArguments,
  type StoryLayerProfileAttributes,
} from './story-project-hub-layer-parser-utils';
import { STORY_RELATIONS_NORMALIZE_TOOL_NAME } from './story-project-hub-relation-prompts';
import {
  isRelationTypeEndpointOnly,
  type RelationExtractionCandidate,
} from './story-relation-ai-tools';

export type NormalizedRelationProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly label: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
};

type ExtractedRelationProfile = {
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
};

export function parseRelationProfileNormalizationToolCall(
  content: string,
  fallbackCandidate: RelationExtractionCandidate,
): NormalizedRelationProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readRelationProfileNormalizationToolCall(parsed, fallbackCandidate);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readRelationProfileNormalizationToolCall(
  value: unknown,
  fallbackCandidate: RelationExtractionCandidate,
): NormalizedRelationProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_RELATIONS_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const relationValue = isUnknownRecord(argumentsValue.relation)
    ? argumentsValue.relation
    : isUnknownRecord(argumentsValue.entity)
      ? argumentsValue.entity
      : argumentsValue;
  const relation = readExtractedRelationProfile(relationValue, fallbackCandidate);

  if (relation === null) {
    return null;
  }

  return {
    attributes: createExtractedRelationAttributes(relation, fallbackCandidate),
    label: `${fallbackCandidate.sourceLabel} -> ${fallbackCandidate.targetLabel}: ${
      relation.relationType
    }`,
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    strength: relation.strength,
    summary:
      normalizeInlineText(relation.summary) ||
      fallbackCandidate.evidence ||
      'Связь из черновика.',
    targetEntityId: relation.targetEntityId,
  };
}

function readExtractedRelationProfile(
  value: unknown,
  fallbackCandidate: RelationExtractionCandidate,
): ExtractedRelationProfile | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const rawRelationType = normalizeInlineText(
    readScalarString(value.relationType) ??
      readScalarString(value.type) ??
      fallbackCandidate.relationType,
  );
  const relationType = normalizeExtractedRelationType(rawRelationType, fallbackCandidate);

  if (relationType.length === 0) {
    return null;
  }

  return {
    relationType,
    sourceEntityId: fallbackCandidate.sourceEntityId,
    strength: clampRelationStrengthValue(value.strength ?? fallbackCandidate.strength),
    // Summary is the only stored/used text; salvage a model's stray dynamics/description into it.
    // Use falsy fallthrough (||) so an empty-string summary still drops to the next source.
    summary:
      readScalarString(value.summary) ||
      readScalarString(value.description) ||
      readScalarString(value.dynamics) ||
      '',
    targetEntityId: fallbackCandidate.targetEntityId,
  };
}

function normalizeExtractedRelationType(
  relationType: string,
  fallbackCandidate: RelationExtractionCandidate,
): string {
  if (
    !isRelationTypeEndpointOnly({
      relationType,
      sourceTerms: createFallbackEndpointTerms(
        fallbackCandidate.sourceLabel,
        fallbackCandidate.sourceRefSlug,
      ),
      targetTerms: createFallbackEndpointTerms(
        fallbackCandidate.targetLabel,
        fallbackCandidate.targetRefSlug,
      ),
    }) &&
    !containsRelationTypePlaceholderEndpoint(relationType)
  ) {
    return relationType;
  }

  return normalizeInlineText(fallbackCandidate.relationType);
}

function createFallbackEndpointTerms(label: string, refSlug: string): readonly string[] {
  return [label, label.replace(/\([^)]*\)/gu, ' '), refSlug];
}

const RELATION_TYPE_PLACEHOLDER_ENDPOINT_TOKENS = new Set([
  'character',
  'npc',
  'protagonist',
  'герой',
  'героиня',
  'нпс',
  'персонаж',
  'протагонист',
]);

function containsRelationTypePlaceholderEndpoint(relationType: string): boolean {
  const tokens =
    normalizeInlineText(relationType)
      .toLocaleLowerCase('ru-RU')
      .replace(/ё/gu, 'е')
      .match(/[\p{L}\p{N}_]+/giu) ?? [];

  return tokens.some((token) => RELATION_TYPE_PLACEHOLDER_ENDPOINT_TOKENS.has(token));
}

function createExtractedRelationAttributes(
  relation: ExtractedRelationProfile,
  fallbackCandidate: RelationExtractionCandidate,
): StoryLayerProfileAttributes {
  const attributes: StoryLayerProfileAttributes = {
    profileStatus: 'candidate',
    sourceNodeId: fallbackCandidate.id,
    storyRelationProfileVersion: 1,
  };

  // Only summary is stored now — it is the single relation text the runtime reads.
  addStringAttribute(attributes, 'summary', relation.summary);

  return attributes;
}

function clampRelationStrengthValue(value: unknown): number {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number.parseInt(value, 10) : 0;

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(-100, Math.min(100, Math.round(parsed)));
}
