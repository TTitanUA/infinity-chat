import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { storySubjectiveValueSchema } from '@shared/story-subjective';
import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type ImagePoiseProposalDraft = StorySubjectiveProposalDraft & {
  readonly source: 'system';
};

export type CreateImagePoiseProposalDraftsInput = {
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
  readonly currentSubjectiveRows?: readonly StorySubjectiveStateRow[];
};

export function createImagePoiseProposalDrafts(
  input: CreateImagePoiseProposalDraftsInput,
): ImagePoiseProposalDraft[] {
  const entityRefsById = new Map(input.storyEntityRefs.map((ref) => [ref.id, ref]));
  const knownEntityIds = new Set([
    ...input.storyEntityRefs.map((ref) => ref.id),
    ...input.holderEntityIds,
  ]);
  const holderEntityIds = new Set(input.holderEntityIds);
  const presentEntityIds = new Set(input.presentEntityIds);
  const drafts: ImagePoiseProposalDraft[] = [];

  for (const intent of input.characterAgentIntents) {
    if (intent.status !== 'ok' || !holderEntityIds.has(intent.entityId)) {
      continue;
    }

    const imageIntent = intent.imageIntent;

    if (imageIntent === null) {
      continue;
    }

    const desiredShift = imageIntent.desiredShift.trim();
    const audienceEntityId = imageIntent.targetEntityId;
    const aboutTargetId = imageIntent.aboutEntityId ?? intent.entityId;

    if (
      desiredShift.length === 0 ||
      audienceEntityId === null ||
      audienceEntityId === intent.entityId ||
      !knownEntityIds.has(audienceEntityId) ||
      !presentEntityIds.has(audienceEntityId) ||
      !knownEntityIds.has(aboutTargetId) ||
      !presentEntityIds.has(aboutTargetId)
    ) {
      continue;
    }

    const method = imageIntent.method.trim();
    const publicSurfaceCount = countPublicSurfaceSignals(intent);

    if (method.length === 0 || publicSurfaceCount === 0) {
      continue;
    }

    const priorDesiredImageMatch = hasMatchingDesiredImageRow({
      rows: input.currentSubjectiveRows ?? [],
      actorEntityId: intent.entityId,
      audienceEntityId,
      desiredShift,
    });
    const audiencePhantom = classifyExistingAudiencePhantom({
      rows: input.currentSubjectiveRows ?? [],
      holderEntityId: audienceEntityId,
      targetEntityId: aboutTargetId,
      stateKey: `image:${aboutTargetId}`,
      desiredShift,
    });
    const confidence = calculateImagePoiseConfidence({
      hasMethod: true,
      publicSurfaceCount,
      priorDesiredImageMatch,
      isThirdPartyAboutTarget: aboutTargetId !== intent.entityId,
      hasStrongDifferentAudiencePhantom: audiencePhantom.strongDifferent,
    });

    if (confidence < 0.52) {
      continue;
    }

    if (
      audiencePhantom.matchingConfidence !== null &&
      audiencePhantom.matchingConfidence >= confidence - 0.05
    ) {
      continue;
    }

    const audienceLabel = formatKnownStoryEntityRef(entityRefsById, audienceEntityId);
    const aboutLabel = formatKnownStoryEntityRef(entityRefsById, aboutTargetId);
    const existingAudiencePhantom = audiencePhantom.strongDifferent
      ? 'strongDifferent'
      : audiencePhantom.matchingConfidence === null
        ? 'none'
        : 'matching';

    drafts.push({
      holderEntityId: audienceEntityId,
      targetEntityId: aboutTargetId,
      kind: 'phantom',
      stateKey: `image:${aboutTargetId}`,
      proposedValue: {
        summary: `${audienceLabel} может воспринимать ${aboutLabel} как ${desiredShift}`,
        evidence: [method],
        confidence,
        polarity: 0,
        band: null,
        details: {
          source: 'imagePoise',
          attemptHolderEntityId: intent.entityId,
          evidenceSignals: {
            method: true,
            publicSurfaceCount,
            priorDesiredImageMatch,
            existingAudiencePhantom,
          },
        },
      },
      rationale: 'Видимая работа с образом может изменить фантом аудитории.',
      source: 'system',
    });
  }

  return drafts;
}

function formatKnownStoryEntityRef(
  entityRefsById: ReadonlyMap<string, StoryRuntimeEntityRef>,
  entityId: string,
): string {
  const ref = entityRefsById.get(entityId);

  return ref === undefined ? `неизвестная сущность ${entityId}` : formatStoryEntityRef(ref);
}

function countPublicSurfaceSignals(intent: StoryCharacterAgentIntent): number {
  return [
    intent.action,
    hasNonEmptyText(intent.speech) ? intent.speech : intent.line,
    intent.visibleEmotion,
    intent.publicIntent,
  ].filter(hasNonEmptyText).length;
}

function hasMatchingDesiredImageRow(input: {
  readonly rows: readonly StorySubjectiveStateRow[];
  readonly actorEntityId: string;
  readonly audienceEntityId: string;
  readonly desiredShift: string;
}): boolean {
  return input.rows.some(
    (row) =>
      row.holder_entity_id === input.actorEntityId &&
      row.target_entity_id === input.audienceEntityId &&
      row.kind === 'desiredImage' &&
      subjectiveRowMatchesDesiredShift(row, input.desiredShift),
  );
}

function classifyExistingAudiencePhantom(input: {
  readonly rows: readonly StorySubjectiveStateRow[];
  readonly holderEntityId: string;
  readonly targetEntityId: string;
  readonly stateKey: string;
  readonly desiredShift: string;
}): {
  readonly matchingConfidence: number | null;
  readonly strongDifferent: boolean;
} {
  let matchingConfidence: number | null = null;
  let strongDifferent = false;

  for (const row of input.rows) {
    if (
      row.holder_entity_id !== input.holderEntityId ||
      row.target_entity_id !== input.targetEntityId ||
      row.kind !== 'phantom' ||
      row.state_key !== input.stateKey
    ) {
      continue;
    }

    if (subjectiveRowMatchesDesiredShift(row, input.desiredShift)) {
      matchingConfidence =
        matchingConfidence === null ? row.confidence : Math.max(matchingConfidence, row.confidence);
      continue;
    }

    if (row.confidence >= 0.7) {
      strongDifferent = true;
    }
  }

  return { matchingConfidence, strongDifferent };
}

function calculateImagePoiseConfidence(input: {
  readonly hasMethod: boolean;
  readonly publicSurfaceCount: number;
  readonly priorDesiredImageMatch: boolean;
  readonly isThirdPartyAboutTarget: boolean;
  readonly hasStrongDifferentAudiencePhantom: boolean;
}): number {
  const confidence =
    0.47 +
    (input.hasMethod ? 0.05 : 0) +
    Math.min(0.06, 0.02 * input.publicSurfaceCount) +
    (input.priorDesiredImageMatch ? 0.06 : 0) -
    (input.isThirdPartyAboutTarget ? 0.05 : 0) -
    (input.hasStrongDifferentAudiencePhantom ? 0.08 : 0);

  return Math.round(clamp01(confidence) * 100) / 100;
}

function subjectiveRowMatchesDesiredShift(
  row: StorySubjectiveStateRow,
  desiredShift: string,
): boolean {
  const normalizedDesiredShift = normalizeMatchText(desiredShift);

  if (normalizedDesiredShift.length === 0) {
    return false;
  }

  const value = storySubjectiveValueSchema.safeParse(row.value_json);

  if (!value.success) {
    return false;
  }

  const normalizedSummary = normalizeMatchText(value.data.summary);
  const detailsDesiredShift =
    typeof value.data.details.desiredShift === 'string'
      ? normalizeMatchText(value.data.details.desiredShift)
      : '';

  return (
    normalizedSummary.includes(normalizedDesiredShift) ||
    detailsDesiredShift === normalizedDesiredShift
  );
}

function normalizeMatchText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function hasNonEmptyText(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
