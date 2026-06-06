import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';

export const CURRENT_THOUGHT_LIFECYCLE_VALUES = [
  'cleared',
  'expired',
  'suppressed',
  'refocused',
] as const;

export type CurrentThoughtLifecycle = (typeof CURRENT_THOUGHT_LIFECYCLE_VALUES)[number];

export const CURRENT_THOUGHT_INACTIVE_LIFECYCLE_VALUES = [
  'cleared',
  'expired',
  'suppressed',
] as const satisfies readonly CurrentThoughtLifecycle[];

export const CURRENT_THOUGHT_CLEAR_DETAILS_VALUE: CurrentThoughtLifecycle = 'cleared';

const currentThoughtLifecycleValueSet = new Set<string>(CURRENT_THOUGHT_LIFECYCLE_VALUES);
const currentThoughtInactiveLifecycleValueSet = new Set<CurrentThoughtLifecycle>(
  CURRENT_THOUGHT_INACTIVE_LIFECYCLE_VALUES,
);

export function readCurrentThoughtLifecycle(value: unknown): CurrentThoughtLifecycle | null {
  const parsed = storySubjectiveValueSchema.safeParse(value);

  if (!parsed.success) {
    return null;
  }

  const lifecycle = parsed.data.details.currentThoughtLifecycle;

  return isCurrentThoughtLifecycle(lifecycle) ? lifecycle : null;
}

export function isCurrentThoughtInactiveValue(value: unknown): value is StorySubjectiveValue {
  const lifecycle = readCurrentThoughtLifecycle(value);

  return lifecycle !== null && currentThoughtInactiveLifecycleValueSet.has(lifecycle);
}

export function isCurrentThoughtClearValue(value: unknown): value is StorySubjectiveValue {
  return readCurrentThoughtLifecycle(value) === CURRENT_THOUGHT_CLEAR_DETAILS_VALUE;
}

function isCurrentThoughtLifecycle(value: unknown): value is CurrentThoughtLifecycle {
  return typeof value === 'string' && currentThoughtLifecycleValueSet.has(value);
}
