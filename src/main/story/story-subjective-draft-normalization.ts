import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';

export const STORY_CURRENT_THOUGHT_STATE_KEY = 'default';
export const STORY_DRIVE_STATE_KEY = 'default';

export function normalizeStorySubjectiveProposalDrafts<T extends StorySubjectiveProposalDraft>(
  drafts: readonly T[],
): T[] {
  return drafts.map((draft) => {
    if (draft.kind === 'currentThought') {
      return {
        ...draft,
        targetEntityId: null,
        stateKey: STORY_CURRENT_THOUGHT_STATE_KEY,
      };
    }

    if (draft.kind === 'drive') {
      return {
        ...draft,
        targetEntityId: null,
        stateKey: STORY_DRIVE_STATE_KEY,
      };
    }

    return draft;
  });
}
