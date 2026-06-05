import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';

export const CURRENT_THOUGHT_CLEAR_DETAILS_VALUE = 'cleared';

export function isCurrentThoughtClearValue(value: unknown): value is StorySubjectiveValue {
  const parsed = storySubjectiveValueSchema.safeParse(value);

  return (
    parsed.success &&
    parsed.data.details.currentThoughtLifecycle === CURRENT_THOUGHT_CLEAR_DETAILS_VALUE
  );
}
