import type { StoryCodexEntity } from './story-project-hub-map-model';
import {
  STORY_CANON_CANDIDATES_TOOL_NAME,
  STORY_CHARACTER_CANDIDATES_TOOL_NAME,
  STORY_GROUP_CANDIDATES_TOOL_NAME,
  STORY_LOCATION_CANDIDATES_TOOL_NAME,
  STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
} from './story-project-hub-layer-prompt-utils';
import {
  createCandidateId,
  getJsonCandidates,
  getRecordString,
  isUnknownRecord,
  normalizeComparableText,
  normalizeInlineText,
  parseJson,
  readExpectedToolCallRecord,
  readScalarString,
  readString,
  readToolArguments,
  toRecord,
  type CanonCandidateToolCall,
  type CharacterCandidateToolCall,
  type CharacterExtractionCandidate,
  type GroupCandidateToolCall,
  type LocationCandidateToolCall,
  type StoryLayerCandidateToolCall,
  type StorylineCandidateToolCall,
} from './story-project-hub-layer-parser-utils';

type CandidateParserConfig = {
  readonly arrayKeys: readonly string[];
  readonly maxCandidates: number;
  readonly summaryFallback: string;
};

type CandidateDedupConfig = {
  readonly blockedEntityKinds?: (entity: StoryCodexEntity) => boolean;
  readonly blockedExtraAttributeKeys?: readonly string[];
  readonly existingExtraAttributeKeys?: readonly string[];
  readonly kindId: StoryCodexEntity['kindId'];
};

export function parseCharacterCandidateToolCall(
  content: string,
  expectedToolName = STORY_CHARACTER_CANDIDATES_TOOL_NAME,
): CharacterCandidateToolCall | null {
  return parseLayerCandidateToolCall(content, expectedToolName, {
    arrayKeys: ['candidates', 'characters', 'items'],
    maxCandidates: 12,
    summaryFallback: 'AI предложил персонажей.',
  });
}

export function parseLocationCandidateToolCall(
  content: string,
  expectedToolName = STORY_LOCATION_CANDIDATES_TOOL_NAME,
): LocationCandidateToolCall | null {
  return parseLayerCandidateToolCall(content, expectedToolName, {
    arrayKeys: ['candidates', 'locations', 'items'],
    maxCandidates: 16,
    summaryFallback: 'AI предложил локации.',
  });
}

export function parseGroupCandidateToolCall(
  content: string,
  expectedToolName = STORY_GROUP_CANDIDATES_TOOL_NAME,
): GroupCandidateToolCall | null {
  return parseLayerCandidateToolCall(content, expectedToolName, {
    arrayKeys: ['candidates', 'groups', 'factions', 'items'],
    maxCandidates: 16,
    summaryFallback: 'AI предложил группы.',
  });
}

export function parseCanonCandidateToolCall(
  content: string,
  expectedToolName = STORY_CANON_CANDIDATES_TOOL_NAME,
): CanonCandidateToolCall | null {
  return parseLayerCandidateToolCall(content, expectedToolName, {
    arrayKeys: ['candidates', 'facts', 'rules', 'items'],
    maxCandidates: 16,
    summaryFallback: 'AI предложил факты канона.',
  });
}

export function parseStorylineCandidateToolCall(
  content: string,
  expectedToolName = STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
): StorylineCandidateToolCall | null {
  return parseLayerCandidateToolCall(content, expectedToolName, {
    arrayKeys: ['candidates', 'storylines', 'quests', 'items'],
    maxCandidates: 16,
    summaryFallback: 'AI предложил линии истории.',
  });
}

function parseLayerCandidateToolCall(
  content: string,
  expectedToolName: string,
  config: CandidateParserConfig,
): StoryLayerCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readLayerCandidateToolCall(parsed, expectedToolName, config);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readLayerCandidateToolCall(
  value: unknown,
  expectedToolName: string,
  config: CandidateParserConfig,
): StoryLayerCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(value, expectedToolName);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue =
    config.arrayKeys
      .map((key) => argumentsValue[key])
      .find((candidateValue) => Array.isArray(candidateValue)) ?? [];
  const extractionCandidates = (Array.isArray(candidatesValue) ? candidatesValue : [])
    .map(readLayerExtractionCandidate)
    .filter((candidate): candidate is CharacterExtractionCandidate => candidate !== null)
    .slice(0, config.maxCandidates);

  return {
    candidates: extractionCandidates,
    summary: readString(argumentsValue.summary) ?? config.summaryFallback,
  };
}

function readLayerExtractionCandidate(
  value: unknown,
  index: number,
): CharacterExtractionCandidate | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const rawName = normalizeInlineText(
    readScalarString(value.name) ?? readScalarString(value.label) ?? '',
  );
  const rawLabel = normalizeInlineText(readScalarString(value.label) ?? rawName);
  const evidence = normalizeInlineText(
    readScalarString(value.evidence) ?? readScalarString(value.reason) ?? '',
  );
  const name = rawName;
  const label = rawLabel;

  if (name.length === 0 || label.length === 0) {
    return null;
  }

  return {
    evidence,
    id: createCandidateId(name, label, index),
    label,
    name,
  };
}

export function createCharacterCandidatesFromToolCall(
  toolCall: CharacterCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  return createLayerCandidatesFromToolCall(toolCall, entities, { kindId: 'character' });
}

export function createLocationCandidatesFromToolCall(
  toolCall: LocationCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  return createLayerCandidatesFromToolCall(toolCall, entities, { kindId: 'location' });
}

export function createGroupCandidatesFromToolCall(
  toolCall: GroupCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  return createLayerCandidatesFromToolCall(toolCall, entities, { kindId: 'faction' });
}

export function createCanonCandidatesFromToolCall(
  toolCall: CanonCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  return createLayerCandidatesFromToolCall(toolCall, entities, {
    blockedEntityKinds: (entity) => entity.kindId !== 'rule',
    existingExtraAttributeKeys: ['fact'],
    kindId: 'rule',
  });
}

export function createStorylineCandidatesFromToolCall(
  toolCall: StorylineCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  return createLayerCandidatesFromToolCall(toolCall, entities, {
    blockedEntityKinds: (entity) => entity.kindId !== 'quest',
    blockedExtraAttributeKeys: ['fact'],
    kindId: 'quest',
  });
}

function createLayerCandidatesFromToolCall(
  toolCall: StoryLayerCandidateToolCall,
  entities: readonly StoryCodexEntity[],
  config: CandidateDedupConfig,
): readonly CharacterExtractionCandidate[] {
  const existingNames = createEntityNameSet(
    entities.filter((entity) => entity.kindId === config.kindId),
    config.existingExtraAttributeKeys,
  );
  const blockedEntityNames =
    config.blockedEntityKinds === undefined
      ? new Set<string>()
      : createEntityNameSet(
          entities.filter(config.blockedEntityKinds),
          config.blockedExtraAttributeKeys,
        );
  const extractedNames = new Set(existingNames);
  const candidates: CharacterExtractionCandidate[] = [];

  for (const candidate of toolCall.candidates) {
    const label = normalizeInlineText(candidate.label);
    const name = normalizeInlineText(candidate.name);
    const comparableLabel = normalizeComparableText(label);
    const comparableName = normalizeComparableText(name);

    if (
      label.length === 0 ||
      name.length === 0 ||
      extractedNames.has(comparableLabel) ||
      extractedNames.has(comparableName) ||
      blockedEntityNames.has(comparableLabel) ||
      blockedEntityNames.has(comparableName)
    ) {
      continue;
    }

    extractedNames.add(comparableLabel);
    extractedNames.add(comparableName);
    candidates.push({
      ...candidate,
      label,
      name,
    });
  }

  return candidates;
}

function createEntityNameSet(
  entities: readonly StoryCodexEntity[],
  extraAttributeKeys: readonly string[] = [],
): Set<string> {
  return new Set(
    entities
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [
          entity.label,
          getRecordString(attributes, 'name'),
          ...extraAttributeKeys.map((key) => getRecordString(attributes, key)),
        ];
      })
      .filter(Boolean)
      .map(normalizeComparableText),
  );
}
