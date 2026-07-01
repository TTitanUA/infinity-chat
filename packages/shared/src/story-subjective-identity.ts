import type { StorySubjectiveKind } from './story-subjective';

export const STORY_SUBJECTIVE_DEFAULT_STATE_KEY = 'default';
export const STORY_SUBJECTIVE_SELF_TARGET_ENTITY_ID = null;
export const STORY_CURRENT_THOUGHT_STATE_KEY = STORY_SUBJECTIVE_DEFAULT_STATE_KEY;
export const STORY_DRIVE_STATE_KEY = STORY_SUBJECTIVE_DEFAULT_STATE_KEY;

export const storySubjectiveSelfDefaultKindValues = [
  'currentThought',
  'drive',
] as const satisfies readonly StorySubjectiveKind[];
// `phantom` is intentionally NOT in this list (unlike sentiment/belief/desiredImage): a phantom is
// usually about a target's ATTRIBUTE (target required), but a "proposition phantom" — a holder's
// belief about a CAUSE/EVENT rather than about anyone's attribute — legitimately has no target
// (`targetEntityId: null`, gripe: "proposition phantoms"). The attribute-phantom apply path always
// resolves and passes a real targetEntityId, so this relaxation only affects propositions.
export const storySubjectiveTargetRequiredKindValues = [
  'sentiment',
  'belief',
  'desiredImage',
] as const satisfies readonly StorySubjectiveKind[];
// `phantom` stays here so that WHEN a target is given (the attribute-phantom shape), it still
// cannot equal the holder — only its target-required-ness was relaxed above.
export const storySubjectiveNonSelfTargetKindValues = [
  'sentiment',
  'phantom',
  'desiredImage',
] as const satisfies readonly StorySubjectiveKind[];

export type StorySubjectiveIdentityInput = {
  readonly holderEntityId: string;
  readonly targetEntityId?: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
};

export type NormalizedStorySubjectiveIdentity<T extends StorySubjectiveIdentityInput> = Omit<
  T,
  'targetEntityId' | 'stateKey'
> & {
  readonly targetEntityId: string | null;
  readonly stateKey: string;
};

export function normalizeStorySubjectiveIdentity<T extends StorySubjectiveIdentityInput>(
  identity: T,
): NormalizedStorySubjectiveIdentity<T> {
  if (isStorySubjectiveSelfDefaultKind(identity.kind)) {
    if (
      identity.targetEntityId === STORY_SUBJECTIVE_SELF_TARGET_ENTITY_ID &&
      identity.stateKey === STORY_SUBJECTIVE_DEFAULT_STATE_KEY
    ) {
      return identity as NormalizedStorySubjectiveIdentity<T>;
    }

    return {
      ...identity,
      targetEntityId: STORY_SUBJECTIVE_SELF_TARGET_ENTITY_ID,
      stateKey: STORY_SUBJECTIVE_DEFAULT_STATE_KEY,
    } as NormalizedStorySubjectiveIdentity<T>;
  }

  assertStorySubjectiveIdentity(identity);

  return identity as NormalizedStorySubjectiveIdentity<T>;
}

export function assertStorySubjectiveIdentity(identity: StorySubjectiveIdentityInput): void {
  if (isStorySubjectiveSelfDefaultKind(identity.kind)) {
    if (identity.targetEntityId !== null && identity.targetEntityId !== undefined) {
      throw new RangeError(`${identity.kind} subjective identity must use targetEntityId null.`);
    }

    if (identity.stateKey !== STORY_SUBJECTIVE_DEFAULT_STATE_KEY) {
      throw new RangeError(
        `${identity.kind} subjective identity must use stateKey "${STORY_SUBJECTIVE_DEFAULT_STATE_KEY}".`,
      );
    }

    return;
  }

  if (
    isStorySubjectiveTargetRequiredKind(identity.kind) &&
    isMissingTargetEntityId(identity.targetEntityId)
  ) {
    throw new RangeError(`${identity.kind} subjective identity requires a targetEntityId.`);
  }

  // Checked independently of "target required": `phantom` may legitimately have no target (a
  // proposition phantom) BUT when a target IS given it still cannot equal the holder — a phantom
  // about oneself makes no sense either way.
  if (
    isStorySubjectiveNonSelfTargetKind(identity.kind) &&
    !isMissingTargetEntityId(identity.targetEntityId) &&
    identity.targetEntityId === identity.holderEntityId
  ) {
    throw new RangeError(`${identity.kind} subjective identity cannot target its holder.`);
  }
}

export function isStorySubjectiveSelfDefaultKind(
  kind: StorySubjectiveKind,
): kind is (typeof storySubjectiveSelfDefaultKindValues)[number] {
  return (storySubjectiveSelfDefaultKindValues as readonly StorySubjectiveKind[]).includes(kind);
}

export function isStorySubjectiveTargetRequiredKind(
  kind: StorySubjectiveKind,
): kind is (typeof storySubjectiveTargetRequiredKindValues)[number] {
  return (storySubjectiveTargetRequiredKindValues as readonly StorySubjectiveKind[]).includes(kind);
}

export function isStorySubjectiveNonSelfTargetKind(
  kind: StorySubjectiveKind,
): kind is (typeof storySubjectiveNonSelfTargetKindValues)[number] {
  return (storySubjectiveNonSelfTargetKindValues as readonly StorySubjectiveKind[]).includes(kind);
}

function isMissingTargetEntityId(targetEntityId: string | null | undefined): boolean {
  return targetEntityId === null || targetEntityId === undefined || targetEntityId.trim() === '';
}
