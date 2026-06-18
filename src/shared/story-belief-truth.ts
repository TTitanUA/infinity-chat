/**
 * L2-as-knowledge-map (living-world Ф2): a belief is "knowledge" when it matches the L1 truth.
 *
 * These pure helpers classify a holder's belief about a target's attribute against the actual
 * attribute value, and aggregate who holds a correct belief. The comparison is a deterministic
 * token-overlap heuristic (no model call) so it stays cheap for the local-model runtime; the
 * thresholds are tunable. A belief is only assessable when it is pinned to an attribute via
 * `aboutAttribute` — otherwise it is free-text and reported as `unlinked`.
 */

export type StoryBeliefTruthVerdict = 'correct' | 'wrong' | 'partial' | 'unlinked';

export type StoryBeliefLike = {
  readonly aboutAttribute?: string | null;
  readonly summary: string;
  readonly confidence: number;
};

export type StoryAttributeTruthSource = {
  readonly attributes?: Readonly<Record<string, unknown>> | null | undefined;
};

export type ClassifyStoryBeliefOptions = {
  /** Beliefs below this confidence are too tentative to assess against truth. */
  readonly minConfidence?: number;
  /** Token-overlap ratio (matched truth tokens / truth tokens) needed to count as `correct`. */
  readonly correctThreshold?: number;
};

const DEFAULT_MIN_CONFIDENCE = 0.2;
const DEFAULT_CORRECT_THRESHOLD = 0.5;

export function classifyBeliefVsTruth(
  belief: StoryBeliefLike,
  target: StoryAttributeTruthSource,
  options: ClassifyStoryBeliefOptions = {},
): StoryBeliefTruthVerdict {
  const attributeKey = belief.aboutAttribute?.trim();

  if (attributeKey === undefined || attributeKey.length === 0) {
    return 'unlinked';
  }

  const truth = readAttributeString(target.attributes, attributeKey);

  if (truth.length === 0) {
    return 'unlinked';
  }

  const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;

  if (belief.confidence < minConfidence) {
    return 'unlinked';
  }

  const truthTokens = tokenize(truth);

  if (truthTokens.length === 0) {
    return 'unlinked';
  }

  const beliefTokens = new Set(tokenize(belief.summary));
  const matched = truthTokens.filter((token) => beliefTokens.has(token)).length;
  const overlap = matched / truthTokens.length;
  const correctThreshold = options.correctThreshold ?? DEFAULT_CORRECT_THRESHOLD;

  if (overlap >= correctThreshold) {
    return 'correct';
  }

  return overlap > 0 ? 'partial' : 'wrong';
}

export type StoryBeliefStateLike = {
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: string;
  readonly value: StoryBeliefLike;
};

export type WhoKnowsInput = {
  readonly attributeKey: string;
  readonly targetEntityId: string;
  readonly targetAttributes?: Readonly<Record<string, unknown>> | null;
  readonly states: readonly StoryBeliefStateLike[];
  readonly options?: ClassifyStoryBeliefOptions;
};

/**
 * Holders who currently hold a CORRECT belief/phantom about `targetEntityId`'s `attributeKey`.
 * Derived from L2 — there is no stored `knownBy` list. Returns distinct holder ids, order-stable.
 */
export function whoKnows(input: WhoKnowsInput): string[] {
  const known: string[] = [];
  const seen = new Set<string>();

  for (const state of input.states) {
    if (state.targetEntityId !== input.targetEntityId) {
      continue;
    }

    if (state.kind !== 'belief' && state.kind !== 'phantom') {
      continue;
    }

    if (state.value.aboutAttribute?.trim() !== input.attributeKey) {
      continue;
    }

    const verdict = classifyBeliefVsTruth(
      state.value,
      { attributes: input.targetAttributes },
      input.options,
    );

    if (verdict === 'correct' && !seen.has(state.holderEntityId)) {
      seen.add(state.holderEntityId);
      known.push(state.holderEntityId);
    }
  }

  return known;
}

function readAttributeString(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
  key: string,
): string {
  if (attributes === null || attributes === undefined) {
    return '';
  }

  return stringifyAttributeValue(attributes[key]);
}

function stringifyAttributeValue(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value.map(stringifyAttributeValue).filter(Boolean).join('; ');
  }

  return '';
}

const STEM_PREFIX_LENGTH = 5;

// Lightweight prefix stem so Russian inflection (корабля/корабле/корабль) still matches. Crude but
// deterministic and cheap; good enough for a fuzzy truth badge, tunable if it over/under-matches.
function tokenize(text: string): string[] {
  return text
    .toLocaleLowerCase('ru-RU')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2)
    .map((token) => token.slice(0, STEM_PREFIX_LENGTH));
}
