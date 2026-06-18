ALTER TABLE story_entities
  ADD COLUMN IF NOT EXISTS attribute_visibility_json jsonb NOT NULL DEFAULT '{}'::jsonb;
