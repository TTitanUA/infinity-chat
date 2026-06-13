import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import {
  assertStorySubjectiveIdentity,
  isStorySubjectiveSelfDefaultKind,
} from '@shared/story-subjective-identity';
import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type PsycheSignalProposalDraft = StorySubjectiveProposalDraft & {
  readonly source: 'agent';
};

export type CreatePsycheSignalProposalDraftsInput = {
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly holderEntityIds: readonly string[];
};

type SubjectiveProposalKeyDraftLike = Pick<
  StorySubjectiveProposalDraft,
  'holderEntityId' | 'targetEntityId' | 'kind' | 'stateKey'
>;

type PendingSubjectiveProposalKeyLike = {
  readonly holder_entity_id: string;
  readonly target_entity_id: string | null;
  readonly kind: StorySubjectiveProposalDraft['kind'];
  readonly state_key: string;
  readonly proposed_value_json?: unknown;
};

export function createPsycheSignalProposalDrafts(
  input: CreatePsycheSignalProposalDraftsInput,
): PsycheSignalProposalDraft[] {
  const knownEntityIds = new Set([
    ...input.storyEntityRefs.map((ref) => ref.id),
    ...input.holderEntityIds,
  ]);
  const holderEntityIds = new Set(input.holderEntityIds);
  const drafts: PsycheSignalProposalDraft[] = [];

  for (const intent of input.characterAgentIntents) {
    if (intent.status !== 'ok' || !holderEntityIds.has(intent.entityId)) {
      continue;
    }

    for (const signal of intent.psycheSignals) {
      if (signal.targetEntityId !== null && !knownEntityIds.has(signal.targetEntityId)) {
        continue;
      }

      const draft: PsycheSignalProposalDraft = {
        holderEntityId: intent.entityId,
        targetEntityId: signal.targetEntityId,
        kind: signal.kind,
        stateKey: signal.stateKey,
        proposedValue: {
          summary: signal.summary,
          evidence: signal.evidence,
          confidence: signal.confidence,
          polarity: signal.polarity,
          band: signal.band,
          details: { source: 'psycheSignal' },
        },
        rationale:
          signal.rationale.length === 0 ? 'Самоотчет психики персонажа.' : signal.rationale,
        source: 'agent',
      };

      if (!isPsycheSignalSubjectiveIdentitySafe(draft)) {
        continue;
      }

      drafts.push(draft);
    }
  }

  return drafts;
}

function isPsycheSignalSubjectiveIdentitySafe(draft: PsycheSignalProposalDraft): boolean {
  if (isStorySubjectiveSelfDefaultKind(draft.kind)) {
    return true;
  }

  try {
    assertStorySubjectiveIdentity(draft);
    return true;
  } catch {
    return false;
  }
}

export function dedupeExtractorDraftsAgainstPsycheSignalDrafts(
  extractorDrafts: readonly StorySubjectiveProposalDraft[],
  signalDrafts: readonly SubjectiveProposalKeyDraftLike[],
): StorySubjectiveProposalDraft[] {
  return dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts(extractorDrafts, signalDrafts);
}

export function dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts<
  T extends SubjectiveProposalKeyDraftLike,
>(
  extractorDrafts: readonly T[],
  deterministicDrafts: readonly SubjectiveProposalKeyDraftLike[],
): T[] {
  const deterministicKeys = new Set(deterministicDrafts.map(buildStorySubjectiveProposalDraftKey));

  return extractorDrafts.filter(
    (draft) => !deterministicKeys.has(buildStorySubjectiveProposalDraftKey(draft)),
  );
}

export function dedupeStorySubjectiveProposalDrafts<T extends SubjectiveProposalKeyDraftLike>(
  drafts: readonly T[],
): T[] {
  const seenKeys = new Set<string>();
  const dedupedDrafts: T[] = [];

  for (const draft of drafts) {
    const key = buildStorySubjectiveProposalDraftKey(draft);

    if (seenKeys.has(key)) {
      continue;
    }

    seenKeys.add(key);
    dedupedDrafts.push(draft);
  }

  return dedupedDrafts;
}

export function dedupeStorySubjectiveProposalDraftsAgainstPendingProposals<
  T extends SubjectiveProposalKeyDraftLike,
>(drafts: readonly T[], pendingProposals: readonly PendingSubjectiveProposalKeyLike[]): T[] {
  const pendingIdentityOnlyKeys = new Set<string>();
  const pendingExactKeys = new Set<string>();

  for (const proposal of pendingProposals) {
    const identityKey = buildStorySubjectiveProposalDraftKey({
      holderEntityId: proposal.holder_entity_id,
      targetEntityId: proposal.target_entity_id,
      kind: proposal.kind,
      stateKey: proposal.state_key,
    });

    if (Object.hasOwn(proposal, 'proposed_value_json')) {
      pendingExactKeys.add(
        buildStorySubjectiveProposalExactPendingKey(identityKey, proposal.proposed_value_json),
      );
      continue;
    }

    pendingIdentityOnlyKeys.add(identityKey);
  }

  return drafts.filter((draft) => {
    const identityKey = buildStorySubjectiveProposalDraftKey(draft);

    return (
      !pendingIdentityOnlyKeys.has(identityKey) &&
      !pendingExactKeys.has(buildStorySubjectiveProposalExactDraftKey(identityKey, draft))
    );
  });
}

export function buildStorySubjectiveProposalDraftKey(
  draftLike: SubjectiveProposalKeyDraftLike,
): string {
  return [
    draftLike.holderEntityId,
    draftLike.targetEntityId ?? '',
    draftLike.kind,
    draftLike.stateKey,
  ].join('\u0000');
}

function buildStorySubjectiveProposalExactDraftKey(
  identityKey: string,
  draft: SubjectiveProposalKeyDraftLike,
): string {
  const value = 'proposedValue' in draft ? draft.proposedValue : undefined;

  return buildStorySubjectiveProposalExactPendingKey(identityKey, value);
}

function buildStorySubjectiveProposalExactPendingKey(
  identityKey: string,
  proposedValue: unknown,
): string {
  return `${identityKey}\u0000${stableStringify(normalizeStableValue(proposedValue))}`;
}

function normalizeStableValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.trim().replace(/\s+/gu, ' ');
  }

  if (Array.isArray(value)) {
    return value.map(normalizeStableValue);
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, normalizeStableValue(entry)]),
    );
  }

  return value;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value);
}
