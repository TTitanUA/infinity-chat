import type { StorySubjectiveKind } from './story-subjective';

export const STORY_SUBJECTIVE_DEFAULT_STATE_KEY = 'default';
export const STORY_SUBJECTIVE_SELF_TARGET_ENTITY_ID = null;
export const STORY_CURRENT_THOUGHT_STATE_KEY = STORY_SUBJECTIVE_DEFAULT_STATE_KEY;
export const STORY_DRIVE_STATE_KEY = STORY_SUBJECTIVE_DEFAULT_STATE_KEY;

export const storySubjectiveSelfDefaultKindValues = [
  'currentThought',
  'drive',
] as const satisfies readonly StorySubjectiveKind[];
export const storySubjectiveTargetRequiredKindValues = [
  'sentiment',
  'belief',
  'phantom',
  'desiredImage',
] as const satisfies readonly StorySubjectiveKind[];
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

  if (!isStorySubjectiveTargetRequiredKind(identity.kind)) {
    return;
  }

  if (isMissingTargetEntityId(identity.targetEntityId)) {
    throw new RangeError(`${identity.kind} subjective identity requires a targetEntityId.`);
  }

  if (
    isStorySubjectiveNonSelfTargetKind(identity.kind) &&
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
