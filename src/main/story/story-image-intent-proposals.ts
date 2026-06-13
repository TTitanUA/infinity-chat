import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type ImageIntentProposalDraft = StorySubjectiveProposalDraft & {
  readonly source: 'agent';
};

export type CreateImageIntentProposalDraftsInput = {
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
};

export function createImageIntentProposalDrafts(
  input: CreateImageIntentProposalDraftsInput,
): ImageIntentProposalDraft[] {
  const knownEntityIds = new Set([
    ...input.storyEntityRefs.map((ref) => ref.id),
    ...input.holderEntityIds,
  ]);
  const holderEntityIds = new Set(input.holderEntityIds);
  const presentEntityIds = new Set(input.presentEntityIds);
  const drafts: ImageIntentProposalDraft[] = [];

  for (const intent of input.characterAgentIntents) {
    if (intent.status !== 'ok' || !holderEntityIds.has(intent.entityId)) {
      continue;
    }

    const imageIntent = intent.imageIntent;

    if (imageIntent === null) {
      continue;
    }

    const desiredShift = imageIntent.desiredShift.trim();
    const targetEntityId = imageIntent.targetEntityId;

    if (
      desiredShift.length === 0 ||
      targetEntityId === null ||
      targetEntityId === intent.entityId ||
      !knownEntityIds.has(targetEntityId) ||
      !presentEntityIds.has(targetEntityId)
    ) {
      continue;
    }

    const method = imageIntent.method.trim();
    const aboutEntityId =
      imageIntent.aboutEntityId !== null &&
      knownEntityIds.has(imageIntent.aboutEntityId) &&
      presentEntityIds.has(imageIntent.aboutEntityId)
        ? imageIntent.aboutEntityId
        : null;

    drafts.push({
      holderEntityId: intent.entityId,
      targetEntityId,
      kind: 'desiredImage',
      stateKey: 'default',
      proposedValue: {
        summary: desiredShift,
        evidence: method.length === 0 ? [] : [method],
        confidence: 0.65,
        polarity: 0,
        band: null,
        details: createImageIntentDetails({
          audience: imageIntent.audience,
          about: imageIntent.about,
          method,
          aboutEntityId,
        }),
      },
      rationale: 'Намерение образа NPC направлено на присутствующую в сцене сущность.',
      source: 'agent',
    });
  }

  return drafts;
}

function createImageIntentDetails(input: {
  readonly audience: string;
  readonly about: string;
  readonly method: string;
  readonly aboutEntityId: string | null;
}): Record<string, unknown> {
  return {
    source: 'imageIntent',
    audience: input.audience.trim(),
    about: input.about.trim(),
    method: input.method,
    aboutEntityId: input.aboutEntityId,
  };
}
