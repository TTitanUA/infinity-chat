DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'story_entities'
      AND column_name = 'name'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'story_entities'
      AND column_name = 'label'
  )
  THEN
    ALTER TABLE story_entities RENAME COLUMN name TO label;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS story_entity_profile_fields (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind_id text NOT NULL REFERENCES story_entity_kinds(id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  field_type text NOT NULL
    CHECK (field_type IN ('short_text', 'tag_list', 'number', 'select')),
  value_format text NOT NULL
    CHECK (value_format IN (
      'free_text',
      'sd_visual_tags',
      'compact_tags',
      'range',
      'number',
      'enum_one',
      'enum_many'
    )),
  storage_path text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  is_enabled boolean NOT NULL DEFAULT true,
  is_required boolean NOT NULL DEFAULT false,
  ai_editable boolean NOT NULL DEFAULT true,
  include_in_context boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 1000 CHECK (sort_order >= 0),
  prompt_hint text NOT NULL DEFAULT '',
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, kind_id, key)
);

CREATE INDEX IF NOT EXISTS idx_story_profile_fields_project_kind
ON story_entity_profile_fields(project_id, kind_id, is_enabled, sort_order, key);
