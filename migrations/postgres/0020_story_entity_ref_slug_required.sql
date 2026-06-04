DELETE FROM story_entities
WHERE ref_slug IS NULL OR btrim(ref_slug) = '';

ALTER TABLE story_entities
  ALTER COLUMN ref_slug SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema = current_schema()
      AND table_name = 'story_entities'
      AND constraint_name = 'story_entities_ref_slug_not_blank'
  ) THEN
    ALTER TABLE story_entities
      ADD CONSTRAINT story_entities_ref_slug_not_blank CHECK (btrim(ref_slug) <> '');
  END IF;
END $$;
