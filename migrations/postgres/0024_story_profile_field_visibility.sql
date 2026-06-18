ALTER TABLE story_entity_profile_fields
  ADD COLUMN IF NOT EXISTS default_visibility text NOT NULL DEFAULT 'public';

ALTER TABLE story_entity_profile_fields
  DROP CONSTRAINT IF EXISTS story_entity_profile_fields_default_visibility_check;

ALTER TABLE story_entity_profile_fields
  ADD CONSTRAINT story_entity_profile_fields_default_visibility_check
  CHECK (default_visibility IN ('public', 'private'));
