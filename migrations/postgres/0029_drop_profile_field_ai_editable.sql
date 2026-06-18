-- The per-field "AI may edit" flag only ever gated the authoring assistants (never live
-- in-scene extraction), so it was confusing more than useful. Drop it; the model-context
-- lever (include_in_context) stays.
ALTER TABLE story_entity_profile_fields
  DROP COLUMN IF EXISTS ai_editable;
