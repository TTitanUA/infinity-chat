ALTER TABLE story_subjective_states
  DROP CONSTRAINT IF EXISTS story_subjective_states_kind_check;

ALTER TABLE story_subjective_states
  ADD CONSTRAINT story_subjective_states_kind_check
  CHECK (
    kind IN ('sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought', 'drive')
  );

ALTER TABLE story_subjective_proposals
  DROP CONSTRAINT IF EXISTS story_subjective_proposals_kind_check;

ALTER TABLE story_subjective_proposals
  ADD CONSTRAINT story_subjective_proposals_kind_check
  CHECK (
    kind IN ('sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought', 'drive')
  );
