import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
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
    const audienceLabel = entityRefsById.get(audienceEntityId)?.label.trim() || 'Audience';
    const aboutLabel = entityRefsById.get(aboutTargetId)?.label.trim() || aboutTargetId;

    drafts.push({
      holderEntityId: audienceEntityId,
      targetEntityId: aboutTargetId,
      kind: 'phantom',
      stateKey: `image:${aboutTargetId}`,
      proposedValue: {
        summary: `${audienceLabel} may read ${aboutLabel} as ${desiredShift}`,
        evidence: method.length === 0 ? [] : [method],
        confidence: 0.55,
        polarity: 0,
        band: null,
        details: {
          source: 'imagePoise',
          attemptHolderEntityId: intent.entityId,
          method,
          desiredShift,
        },
      },
      rationale: 'Visible image management may shape an audience phantom.',
      source: 'system',
    });
  }

  return drafts;
}
