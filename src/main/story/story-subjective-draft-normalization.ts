import { normalizeStorySubjectiveIdentity } from '@shared/story-subjective-identity';
import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';

export {
  STORY_CURRENT_THOUGHT_STATE_KEY,
  STORY_DRIVE_STATE_KEY,
} from '@shared/story-subjective-identity';

export function normalizeStorySubjectiveProposalDrafts<T extends StorySubjectiveProposalDraft>(
  drafts: readonly T[],
): T[] {
  return drafts.map((draft) => normalizeStorySubjectiveIdentity(draft) as T);
}
