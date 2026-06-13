ALTER TABLE story_entity_profile_fields
  ADD COLUMN IF NOT EXISTS gender_scope text NOT NULL DEFAULT 'all';

ALTER TABLE story_entity_profile_fields
  DROP CONSTRAINT IF EXISTS story_entity_profile_fields_gender_scope_check;

ALTER TABLE story_entity_profile_fields
  ADD CONSTRAINT story_entity_profile_fields_gender_scope_check
  CHECK (gender_scope IN ('all', 'male', 'female'));

ALTER TABLE story_entity_profile_fields
  DROP CONSTRAINT IF EXISTS story_entity_profile_fields_gender_scope_kind_check;

ALTER TABLE story_entity_profile_fields
  ADD CONSTRAINT story_entity_profile_fields_gender_scope_kind_check
  CHECK (kind_id = 'character' OR gender_scope = 'all');
