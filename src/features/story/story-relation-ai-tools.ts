import type { JsonValue } from '@shared/ipc';
import type { StoryEntityRefLike } from '@shared/story-entity-refs';
import { formatStoryRelationEntityReference } from './story-relation-prompt-formatters';

export {
  formatRelationMatrixParticipantCompact,
  formatStoryEntitiesForRelationPrompt,
} from './story-relation-prompt-formatters';

export const STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME = 'relations.validate_candidates';

export type RelationToolIdForAi =
  | 'canon'
  | 'characters'
  | 'entity-locations'
  | 'groups'
  | 'location-topology';

export type RelationToolConfigForAi = {
  readonly id: RelationToolIdForAi;
};

export type StoryRelationAiEntity = {
  readonly attributes?: JsonValue;
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly refSlug: string;
  readonly status: string;
  readonly summary: string;
};

export type StoryRelationAiRelation = {
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly status: string;
  readonly targetEntityId: string;
};

export type RelationToolCandidate = {
  readonly evidence: string;
  readonly relationType: string;
  readonly sourceRefSlug: string;
  readonly strength: number;
  readonly targetRefSlug: string;
};

export type RelationExtractionCandidate = {
  readonly evidence: string;
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly sourceLabel: string;
  readonly sourceRefSlug: string;
  readonly strength: number;
  readonly targetEntityId: string;
  readonly targetLabel: string;
  readonly targetRefSlug: string;
};

export type RelationCandidateToolCall = {
  readonly candidates: readonly RelationToolCandidate[];
  readonly summary: string;
};

type StoryRelationAiRefEntity = StoryRelationAiEntity &
  StoryEntityRefLike & {
    readonly name?: string;
  };

type StoryRelationEntityReferenceIndex = {
  readonly byLabelOrName: ReadonlyMap<string, StoryRelationAiRefEntity | null>;
  readonly byRefSlug: ReadonlyMap<string, StoryRelationAiRefEntity>;
};

export function parseRelationCandidateToolCall(content: string): RelationCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readRelationCandidateToolCall(parsed);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

export function readRelationCandidateToolCall(value: unknown): RelationCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(
    value,
    STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME,
  );

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.relations)
      ? argumentsValue.relations
      : Array.isArray(argumentsValue.items)
        ? argumentsValue.items
        : [];
  const relationCandidates = candidatesValue
    .map(readRelationToolCandidate)
    .filter((candidate): candidate is RelationToolCandidate => candidate !== null)
    .slice(0, 24);

  return {
    candidates: relationCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил связи.',
  };
}

export function createRelationCandidatesFromToolCall({
  entities,
  relationTool,
  relations,
  toolCall,
}: {
  readonly entities: readonly StoryRelationAiEntity[];
  readonly relationTool: RelationToolConfigForAi;
  readonly relations: readonly StoryRelationAiRelation[];
  readonly toolCall: RelationCandidateToolCall;
}): readonly RelationExtractionCandidate[] {
  const entityReferenceIndex = createStoryRelationEntityReferenceIndex(
    entities.filter((entity) => entity.status === 'active').map(toStoryRelationAiRefEntity),
  );
  const seenRelations = new Set(
    relations.filter((relation) => relation.status === 'active').map(createRelationComparableKey),
  );
  const candidates: RelationExtractionCandidate[] = [];

  for (const candidate of toolCall.candidates) {
    const source = resolveStoryRelationEntityReference(
      candidate.sourceRefSlug,
      entityReferenceIndex,
    );
    const target = resolveStoryRelationEntityReference(
      candidate.targetRefSlug,
      entityReferenceIndex,
    );
    const relationType = normalizeInlineText(candidate.relationType);

    if (!source || !target || source.id === target.id || relationType.length === 0) {
      continue;
    }

    if (
      isRelationTypeEndpointOnly({
        relationType,
        sourceTerms: createRelationEndpointTerms(source),
        targetTerms: createRelationEndpointTerms(target),
      })
    ) {
      continue;
    }

    if (!isRelationCandidateInToolScope({ relationTool, source, target })) {
      continue;
    }

    const comparableKey = createRelationCandidateComparableKey({
      relationType,
      sourceEntityId: source.id,
      targetEntityId: target.id,
    });

    if (seenRelations.has(comparableKey)) {
      continue;
    }

    const sourceLabel = formatStoryRelationEntityReference(source);
    const targetLabel = formatStoryRelationEntityReference(target);

    seenRelations.add(comparableKey);
    candidates.push({
      evidence: candidate.evidence,
      id: createRelationCandidateId(
        source.refSlug,
        target.refSlug,
        relationType,
        candidates.length,
      ),
      label: `${sourceLabel} -> ${targetLabel}: ${relationType}`,
      name: relationType,
      relationType,
      sourceEntityId: source.id,
      sourceLabel,
      sourceRefSlug: source.refSlug,
      strength: clampRelationStrengthValue(candidate.strength),
      targetEntityId: target.id,
      targetLabel,
      targetRefSlug: target.refSlug,
    });
  }

  return candidates;
}

export function createRelationCandidateComparableKey({
  relationType,
  sourceEntityId,
  targetEntityId,
}: {
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
}): string {
  const normalizedType = normalizeComparableText(relationType);
  const normalizedSource = normalizeComparableText(sourceEntityId);
  const normalizedTarget = normalizeComparableText(targetEntityId);
  const orderedPair = [normalizedSource, normalizedTarget].sort().join('::');

  return `${orderedPair}::${normalizedType}`;
}

export function isRelationTypeEndpointOnly({
  relationType,
  sourceTerms,
  targetTerms,
}: {
  readonly relationType: string;
  readonly sourceTerms: readonly string[];
  readonly targetTerms: readonly string[];
}): boolean {
  const relationTokens = tokenizeRelationEndpointText(relationType).filter(
    (token) => !RELATION_ENDPOINT_CONNECTOR_TOKENS.has(token),
  );
  const sourceTokens = createRelationEndpointTokenSet(sourceTerms);
  const targetTokens = createRelationEndpointTokenSet(targetTerms);

  if (relationTokens.length === 0 || sourceTokens.size === 0 || targetTokens.size === 0) {
    return false;
  }

  const endpointTokens = new Set([...sourceTokens, ...targetTokens]);
  const hasSourceToken = relationTokens.some((token) => sourceTokens.has(token));
  const hasTargetToken = relationTokens.some((token) => targetTokens.has(token));

  return (
    hasSourceToken &&
    hasTargetToken &&
    relationTokens.every((token) => endpointTokens.has(token))
  );
}

function readRelationToolCandidate(value: unknown): RelationToolCandidate | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const sourceRefSlug = normalizeInlineText(
    readScalarString(value.sourceRefSlug) ?? readScalarString(value.sourceEntityId) ?? '',
  );
  const targetRefSlug = normalizeInlineText(
    readScalarString(value.targetRefSlug) ?? readScalarString(value.targetEntityId) ?? '',
  );
  const relationType = normalizeInlineText(
    readScalarString(value.relationType) ?? readScalarString(value.type) ?? '',
  );
  const evidence = normalizeInlineText(
    readScalarString(value.evidence) ?? readScalarString(value.reason) ?? '',
  );

  if (sourceRefSlug.length === 0 || targetRefSlug.length === 0 || relationType.length === 0) {
    return null;
  }

  return {
    evidence,
    relationType,
    sourceRefSlug,
    strength: clampRelationStrengthValue(value.strength),
    targetRefSlug,
  };
}

const RELATION_ENDPOINT_CONNECTOR_TOKENS = new Set([
  'and',
  'or',
  'или',
  'и',
  'между',
  'с',
  'со',
]);

function createRelationEndpointTerms(entity: StoryRelationAiRefEntity): readonly string[] {
  return [entity.label, entity.name ?? '', entity.refSlug];
}

function createRelationEndpointTokenSet(terms: readonly string[]): Set<string> {
  const tokens = new Set<string>();

  for (const term of terms) {
    for (const token of tokenizeRelationEndpointText(term)) {
      tokens.add(token);
    }
  }

  return tokens;
}

function tokenizeRelationEndpointText(value: string): readonly string[] {
  return (
    normalizeComparableText(value)
      .replace(/ё/gu, 'е')
      .match(/[\p{L}\p{N}_]+/giu) ?? []
  );
}

function createRelationComparableKey(relation: StoryRelationAiRelation): string {
  return createRelationCandidateComparableKey({
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    targetEntityId: relation.targetEntityId,
  });
}

function isRelationCandidateInToolScope({
  relationTool,
  source,
  target,
}: {
  readonly relationTool: RelationToolConfigForAi;
  readonly source: StoryRelationAiEntity;
  readonly target: StoryRelationAiEntity;
}): boolean {
  switch (relationTool.id) {
    case 'canon':
      return isCanonRelationScopePair(source.kindId, target.kindId);
    case 'characters':
      return source.kindId === 'character' && target.kindId === 'character';
    case 'groups':
      return (
        (source.kindId === 'faction' || target.kindId === 'faction') &&
        source.kindId !== 'location' &&
        target.kindId !== 'location' &&
        source.kindId !== 'rule' &&
        target.kindId !== 'rule'
      );
    case 'entity-locations':
      return isEntityLocationRelationScopePair(source.kindId, target.kindId);
    case 'location-topology':
      return source.kindId === 'location' && target.kindId === 'location';
  }
}

function isEntityLocationRelationScopePair(sourceKindId: string, targetKindId: string): boolean {
  return (
    (sourceKindId === 'character' || sourceKindId === 'faction') && targetKindId === 'location'
  );
}

function isCanonRelationScopePair(sourceKindId: string, targetKindId: string): boolean {
  return (
    (sourceKindId === 'rule' || targetKindId === 'rule') &&
    isCanonRelationScopeKind(sourceKindId) &&
    isCanonRelationScopeKind(targetKindId)
  );
}

function isCanonRelationScopeKind(kindId: string): boolean {
  return (
    kindId === 'character' || kindId === 'faction' || kindId === 'location' || kindId === 'rule'
  );
}

function toStoryRelationAiRefEntity(entity: StoryRelationAiEntity): StoryRelationAiRefEntity {
  const attributes = toRecord(entity.attributes);
  const name = getRecordString(attributes, 'name');

  return {
    ...entity,
    ...(name.length > 0 ? { name } : {}),
  };
}

function createStoryRelationEntityReferenceIndex(
  entities: readonly StoryRelationAiRefEntity[],
): StoryRelationEntityReferenceIndex {
  const byRefSlug = new Map<string, StoryRelationAiRefEntity>();
  const byLabelOrName = new Map<string, StoryRelationAiRefEntity | null>();

  const addLabelOrName = (
    reference: string | undefined,
    entity: StoryRelationAiRefEntity,
  ): void => {
    if (reference === undefined || reference.length === 0) {
      return;
    }

    const existing = byLabelOrName.get(reference);

    if (existing === undefined) {
      byLabelOrName.set(reference, entity);
      return;
    }

    if (existing !== null && existing.id !== entity.id) {
      byLabelOrName.set(reference, null);
    }
  };

  for (const entity of entities) {
    byRefSlug.set(entity.refSlug, entity);
    addLabelOrName(entity.label, entity);
    addLabelOrName(entity.name, entity);
  }

  return { byLabelOrName, byRefSlug };
}

function resolveStoryRelationEntityReference(
  reference: string,
  index: StoryRelationEntityReferenceIndex,
): StoryRelationAiRefEntity | null {
  if (reference.trim().length === 0) {
    return null;
  }

  return index.byRefSlug.get(reference) ?? index.byLabelOrName.get(reference) ?? null;
}

function createRelationCandidateId(
  sourceRefSlug: string,
  targetRefSlug: string,
  relationType: string,
  index: number,
): string {
  const seed = normalizeComparableText(`${sourceRefSlug}-${targetRefSlug}-${relationType}`)
    .replace(/[^\p{L}\p{N}]+/giu, '-')
    .replace(/^-+|-+$/gu, '');

  return `relation-candidate-${index}-${seed || 'relation'}`;
}

function readExpectedToolCallRecord(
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

function readToolArguments(value: Record<string, unknown>): Record<string, unknown> {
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

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function normalizeComparableText(value: string): string {
  return normalizeInlineText(value).toLocaleLowerCase('ru-RU');
}

function clampRelationStrengthValue(value: unknown): number {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number.parseInt(value, 10) : 0;

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(-100, Math.min(100, Math.round(parsed)));
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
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

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return value;
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
