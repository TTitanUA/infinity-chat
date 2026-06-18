import type { StoryNpcPrivateProposal } from '@shared/story-scene-memory';
import {
  assertStorySubjectiveIdentity,
  isStorySubjectiveSelfDefaultKind,
} from '@shared/story-subjective-identity';
import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';

/**
 * Дедуп + сборка субъективных пропозалов хода v2 (см. `00plans/story-turn-loop-v2-plan.md`).
 * `createStoryNpcPsycheSignalProposalDrafts` превращает приватный самоотчёт НПС-агента
 * (`NpcPrivateProposal.psycheSignals` из шага 6) в черновики источника 'agent' — это «Агент»-ветка
 * очереди ревью (шаг 9b/10). Generic-дедуп ниже сводит их с extractor-черновиками из финальной прозы.
 */

const STORY_AGENT_PSYCHE_SIGNAL_DEFAULT_CONFIDENCE = 0.65;

export type StoryAgentPsycheSignalProposalDraft = StorySubjectiveProposalDraft & {
  readonly source: 'agent';
};

export function createStoryNpcPsycheSignalProposalDrafts(input: {
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  readonly knownEntityIds: readonly string[];
  readonly holderEntityIds: readonly string[];
}): StoryAgentPsycheSignalProposalDraft[] {
  const knownEntityIds = new Set(input.knownEntityIds);
  const holderEntityIds = new Set(input.holderEntityIds);
  const drafts: StoryAgentPsycheSignalProposalDraft[] = [];

  for (const proposal of input.npcPrivateProposals) {
    if (!holderEntityIds.has(proposal.entityId)) {
      continue;
    }

    for (const signal of proposal.psycheSignals) {
      const targetEntityId = signal.targetEntityId ?? null;

      if (targetEntityId !== null && !knownEntityIds.has(targetEntityId)) {
        continue;
      }

      const rationale =
        signal.rationale !== undefined && signal.rationale.length > 0
          ? signal.rationale
          : 'Самоотчёт психики персонажа.';
      const draft: StoryAgentPsycheSignalProposalDraft = {
        holderEntityId: proposal.entityId,
        targetEntityId,
        kind: signal.kind,
        stateKey: signal.stateKey,
        proposedValue: {
          summary: signal.summary,
          evidence: [...(signal.evidence ?? [])],
          confidence: signal.confidence ?? STORY_AGENT_PSYCHE_SIGNAL_DEFAULT_CONFIDENCE,
          polarity: signal.polarity ?? 0,
          band: signal.band ?? null,
          details: { source: 'psycheSignal' },
          aboutAttribute: null,
        },
        rationale,
        source: 'agent',
      };

      if (!isStoryPsycheSignalIdentitySafe(draft)) {
        continue;
      }

      drafts.push(draft);
    }
  }

  return drafts;
}

function isStoryPsycheSignalIdentitySafe(draft: StorySubjectiveProposalDraft): boolean {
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
