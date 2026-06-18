-- Living-world Ф2.1: subjective state gets a durability scope.
-- Durable perspectives (sentiment/belief/phantom/desiredImage) live at PROJECT scope so
-- opinion accumulates across sessions; volatile psyche (currentThought/drive) stays SESSION
-- scope (ephemeral). session_id remains NOT NULL on every row as evidence provenance — only
-- the uniqueness/read semantics change with scope.

ALTER TABLE story_subjective_states
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'session';

ALTER TABLE story_subjective_states
  DROP CONSTRAINT IF EXISTS story_subjective_states_scope_check;

ALTER TABLE story_subjective_states
  ADD CONSTRAINT story_subjective_states_scope_check
  CHECK (scope IN ('scene', 'session', 'project'));

-- The old identity index always keyed on session_id. Replace it with two partial unique
-- indexes: project-scope identity ignores session_id (one opinion per project), while
-- scene/session-scope identity keeps session_id (ephemeral per session).
DROP INDEX IF EXISTS story_subjective_states_identity_idx;

CREATE UNIQUE INDEX IF NOT EXISTS story_subjective_states_project_identity_idx
  ON story_subjective_states(
    project_id,
    holder_entity_id,
    kind,
    state_key,
    target_entity_identity
  )
  WHERE scope = 'project';

CREATE UNIQUE INDEX IF NOT EXISTS story_subjective_states_session_identity_idx
  ON story_subjective_states(
    project_id,
    session_id,
    holder_entity_id,
    kind,
    state_key,
    target_entity_identity
  )
  WHERE scope <> 'project';
