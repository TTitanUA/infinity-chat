import {
  classifyBeliefVsTruth,
  type StoryBeliefTruthVerdict,
} from '@shared/story-belief-truth';
import type { CharacterBeliefPatchToolCall } from './story-character-assistant-tools';

/**
 * Ф6 (write-side T3): turns a `belief_patch` tool call from the character assistant into a reviewable
 * proposal. The holder is the edited character; the target is resolved by ref/name/label against the
 * project entities. When the belief is pinned to a target attribute (`aboutAttribute`), it is
 * verdicted against the target's truth via the shared classifier so the author sees correct/wrong/
 * partial before persisting. Content is independent of truth (a false belief is allowed). Applied via
 * `storyCodex:authorCharacterBelief`.
 */

export type BeliefTargetEntity = {
  readonly id: string;
  readonly label: string;
  readonly refSlug: string;
  readonly name?: string | null;
  readonly attributes?: unknown;
};

export type CharacterBeliefProposal = {
  readonly aboutAttribute: string | null;
  readonly belief: string;
  readonly confidence: number;
  readonly summary: string;
  readonly targetEntityId: string;
  readonly targetLabel: string;
  readonly verdict: StoryBeliefTruthVerdict;
};

const DEFAULT_BELIEF_CONFIDENCE = 0.6;

export function createCharacterBeliefProposal(
  toolCall: CharacterBeliefPatchToolCall,
  targets: readonly BeliefTargetEntity[],
): CharacterBeliefProposal | null {
  const target = resolveBeliefTarget(toolCall.target, targets);

  if (target === null) {
    return null;
  }

  const belief = toolCall.belief.trim();

  if (belief.length === 0) {
    return null;
  }

  const confidence = clampConfidence(toolCall.confidence);
  const aboutAttribute =
    toolCall.aboutAttribute === null || toolCall.aboutAttribute.trim().length === 0
      ? null
      : toolCall.aboutAttribute.trim();
  const verdict =
    aboutAttribute === null
      ? 'unlinked'
      : classifyBeliefVsTruth(
          { aboutAttribute, summary: belief, confidence },
          { attributes: asRecord(target.attributes) },
        );

  return {
    aboutAttribute,
    belief,
    confidence,
    summary: toolCall.summary.trim() || `Убеждение о ${target.label}.`,
    targetEntityId: target.id,
    targetLabel: target.label,
    verdict,
  };
}

export function describeBeliefVerdict(verdict: StoryBeliefTruthVerdict): string | null {
  if (verdict === 'correct') {
    return 'верно';
  }

  if (verdict === 'wrong') {
    return 'неверно';
  }

  if (verdict === 'partial') {
    return 'частично';
  }

  return null;
}

function resolveBeliefTarget(
  ref: string,
  targets: readonly BeliefTargetEntity[],
): BeliefTargetEntity | null {
  const normalized = ref.trim().toLocaleLowerCase('ru-RU');

  if (normalized.length === 0) {
    return null;
  }

  return (
    targets.find((entity) => entity.refSlug.toLocaleLowerCase('ru-RU') === normalized) ??
    targets.find((entity) => entity.label.toLocaleLowerCase('ru-RU') === normalized) ??
    targets.find(
      (entity) => (entity.name ?? '').trim().toLocaleLowerCase('ru-RU') === normalized,
    ) ??
    null
  );
}

function clampConfidence(value: number | null): number {
  if (value === null || !Number.isFinite(value)) {
    return DEFAULT_BELIEF_CONFIDENCE;
  }

  return Math.min(1, Math.max(0, value));
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}
