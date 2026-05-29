DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'story_entities'
      AND column_name = 'name'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'story_entities'
      AND column_name = 'label'
  )
  THEN
    ALTER TABLE story_entities RENAME COLUMN name TO label;
  END IF;
END;
$$;
