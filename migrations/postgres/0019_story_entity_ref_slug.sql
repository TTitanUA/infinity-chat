ALTER TABLE story_entities ADD COLUMN IF NOT EXISTS ref_slug text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_story_entities_project_ref_slug
ON story_entities(project_id, ref_slug)
WHERE ref_slug IS NOT NULL;
