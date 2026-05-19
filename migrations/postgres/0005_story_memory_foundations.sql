CREATE TABLE IF NOT EXISTS story_entity_kinds (
  id text PRIMARY KEY,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO story_entity_kinds (id, label)
VALUES
  ('character', 'Character'),
  ('location', 'Location'),
  ('faction', 'Faction'),
  ('item', 'Item'),
  ('quest', 'Quest'),
  ('rule', 'Rule'),
  ('species', 'Species'),
  ('magic-system', 'Magic System')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS story_entities (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind_id text NOT NULL REFERENCES story_entity_kinds(id),
  name text NOT NULL,
  summary text NOT NULL DEFAULT '',
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'assistant-visible', 'user-visible')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS story_events (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE SET NULL,
  scene_key text,
  story_time text,
  status text NOT NULL DEFAULT 'canon'
    CHECK (status IN ('draft', 'canon', 'alternate', 'archived')),
  summary text NOT NULL,
  source_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS story_event_entities (
  event_id text NOT NULL REFERENCES story_events(id) ON DELETE CASCADE,
  entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  role text NOT NULL,
  PRIMARY KEY (event_id, entity_id, role)
);

CREATE TABLE IF NOT EXISTS story_relations (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  target_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  relation_type text NOT NULL,
  strength integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'assistant-visible', 'user-visible')),
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_story_entities_project_kind
ON story_entities(project_id, kind_id, status);

CREATE INDEX IF NOT EXISTS idx_story_events_project_session
ON story_events(project_id, session_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_story_relations_source
ON story_relations(project_id, source_entity_id, relation_type, status);

CREATE OR REPLACE FUNCTION validate_story_events_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'story_events.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.source_message_id
        AND messages.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'story_events.source_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_events_validate_project_scope_insert ON story_events;
DROP TRIGGER IF EXISTS story_events_validate_project_scope_update ON story_events;

CREATE TRIGGER story_events_validate_project_scope_insert
BEFORE INSERT ON story_events
FOR EACH ROW EXECUTE FUNCTION validate_story_events_project_scope();

CREATE TRIGGER story_events_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, source_message_id ON story_events
FOR EACH ROW EXECUTE FUNCTION validate_story_events_project_scope();

CREATE OR REPLACE FUNCTION validate_story_event_entities_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM story_events
    JOIN story_entities ON story_entities.id = NEW.entity_id
    WHERE story_events.id = NEW.event_id
      AND story_entities.project_id = story_events.project_id
  )
  THEN
    RAISE EXCEPTION 'story_event_entities.entity_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_event_entities_validate_project_scope_insert ON story_event_entities;
DROP TRIGGER IF EXISTS story_event_entities_validate_project_scope_update ON story_event_entities;

CREATE TRIGGER story_event_entities_validate_project_scope_insert
BEFORE INSERT ON story_event_entities
FOR EACH ROW EXECUTE FUNCTION validate_story_event_entities_project_scope();

CREATE TRIGGER story_event_entities_validate_project_scope_update
BEFORE UPDATE OF event_id, entity_id ON story_event_entities
FOR EACH ROW EXECUTE FUNCTION validate_story_event_entities_project_scope();

CREATE OR REPLACE FUNCTION validate_story_relations_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM story_entities
    WHERE story_entities.id = NEW.source_entity_id
      AND story_entities.project_id = NEW.project_id
  )
  THEN
    RAISE EXCEPTION 'story_relations.source_entity_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM story_entities
    WHERE story_entities.id = NEW.target_entity_id
      AND story_entities.project_id = NEW.project_id
  )
  THEN
    RAISE EXCEPTION 'story_relations.target_entity_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_relations_validate_project_scope_insert ON story_relations;
DROP TRIGGER IF EXISTS story_relations_validate_project_scope_update ON story_relations;

CREATE TRIGGER story_relations_validate_project_scope_insert
BEFORE INSERT ON story_relations
FOR EACH ROW EXECUTE FUNCTION validate_story_relations_project_scope();

CREATE TRIGGER story_relations_validate_project_scope_update
BEFORE UPDATE OF project_id, source_entity_id, target_entity_id ON story_relations
FOR EACH ROW EXECUTE FUNCTION validate_story_relations_project_scope();
