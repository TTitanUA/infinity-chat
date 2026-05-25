CREATE TABLE IF NOT EXISTS story_character_agents (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  display_name text NOT NULL DEFAULT '',
  public_persona text NOT NULL DEFAULT '',
  private_notes text NOT NULL DEFAULT '',
  goals_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  boundaries_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_id)
);

CREATE INDEX IF NOT EXISTS story_character_agents_project_idx
  ON story_character_agents(project_id, enabled, entity_id);

CREATE TABLE IF NOT EXISTS story_character_agent_runs (
  id text PRIMARY KEY,
  turn_run_id text NOT NULL,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  agent_id text NOT NULL REFERENCES story_character_agents(id) ON DELETE CASCADE,
  entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  user_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  narrator_assistant_message_id text REFERENCES messages(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('ok', 'error', 'skipped')),
  sanitized_intent_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  trace_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS story_character_agent_runs_turn_idx
  ON story_character_agent_runs(project_id, session_id, turn_run_id, created_at ASC);

CREATE INDEX IF NOT EXISTS story_character_agent_runs_narrator_idx
  ON story_character_agent_runs(narrator_assistant_message_id, created_at ASC)
  WHERE narrator_assistant_message_id IS NOT NULL;

CREATE OR REPLACE FUNCTION validate_story_character_agents_entity_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM story_entities
    WHERE story_entities.id = NEW.entity_id
      AND story_entities.project_id = NEW.project_id
      AND story_entities.kind_id = 'character'
      AND story_entities.status <> 'deleted'
  )
  THEN
    RAISE EXCEPTION 'story_character_agents.entity_id must reference an active character entity in the same project'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_character_agents_validate_entity_scope_insert
  ON story_character_agents;
DROP TRIGGER IF EXISTS story_character_agents_validate_entity_scope_update
  ON story_character_agents;

CREATE TRIGGER story_character_agents_validate_entity_scope_insert
BEFORE INSERT ON story_character_agents
FOR EACH ROW EXECUTE FUNCTION validate_story_character_agents_entity_scope();

CREATE TRIGGER story_character_agents_validate_entity_scope_update
BEFORE UPDATE OF project_id, entity_id ON story_character_agents
FOR EACH ROW EXECUTE FUNCTION validate_story_character_agents_entity_scope();

CREATE OR REPLACE FUNCTION validate_story_character_agent_runs_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM story_character_agents
    WHERE story_character_agents.id = NEW.agent_id
      AND story_character_agents.project_id = NEW.project_id
      AND story_character_agents.entity_id = NEW.entity_id
  )
  THEN
    RAISE EXCEPTION 'story_character_agent_runs.agent_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM story_entities
    WHERE story_entities.id = NEW.entity_id
      AND story_entities.project_id = NEW.project_id
      AND story_entities.kind_id = 'character'
      AND story_entities.status <> 'deleted'
  )
  THEN
    RAISE EXCEPTION 'story_character_agent_runs.entity_id must reference an active character entity in the same project'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM messages
    WHERE messages.id = NEW.user_message_id
      AND messages.project_id = NEW.project_id
      AND messages.session_id = NEW.session_id
      AND messages.role = 'user'
  )
  THEN
    RAISE EXCEPTION 'story_character_agent_runs.user_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.narrator_assistant_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.narrator_assistant_message_id
        AND messages.project_id = NEW.project_id
        AND messages.session_id = NEW.session_id
        AND messages.role = 'assistant'
    )
  THEN
    RAISE EXCEPTION 'story_character_agent_runs.narrator_assistant_message_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_character_agent_runs_validate_scope_insert
  ON story_character_agent_runs;
DROP TRIGGER IF EXISTS story_character_agent_runs_validate_scope_update
  ON story_character_agent_runs;

CREATE TRIGGER story_character_agent_runs_validate_scope_insert
BEFORE INSERT ON story_character_agent_runs
FOR EACH ROW EXECUTE FUNCTION validate_story_character_agent_runs_scope();

CREATE TRIGGER story_character_agent_runs_validate_scope_update
BEFORE UPDATE OF
  project_id,
  session_id,
  agent_id,
  entity_id,
  user_message_id,
  narrator_assistant_message_id
ON story_character_agent_runs
FOR EACH ROW EXECUTE FUNCTION validate_story_character_agent_runs_scope();
