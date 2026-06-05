CREATE TABLE IF NOT EXISTS story_subjective_states (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  holder_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  target_entity_id text REFERENCES story_entities(id) ON DELETE CASCADE,
  target_entity_identity text GENERATED ALWAYS AS (COALESCE(target_entity_id, '__none__')) STORED,
  kind text NOT NULL CHECK (
    kind IN ('sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought')
  ),
  state_key text NOT NULL CHECK (btrim(state_key) <> ''),
  value_json jsonb NOT NULL,
  confidence double precision NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  evidence_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'agent', 'extractor', 'system')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS story_subjective_states_identity_idx
  ON story_subjective_states(
    project_id,
    session_id,
    holder_entity_id,
    kind,
    state_key,
    target_entity_identity
  );

CREATE INDEX IF NOT EXISTS story_subjective_states_holder_idx
  ON story_subjective_states(project_id, session_id, holder_entity_id, kind, state_key);

CREATE INDEX IF NOT EXISTS story_subjective_states_holder_target_idx
  ON story_subjective_states(project_id, session_id, holder_entity_id, target_entity_id);

CREATE TABLE IF NOT EXISTS story_subjective_proposals (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  holder_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  target_entity_id text REFERENCES story_entities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (
    kind IN ('sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought')
  ),
  state_key text NOT NULL CHECK (btrim(state_key) <> ''),
  proposed_value_json jsonb NOT NULL,
  confidence double precision NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  evidence_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  turn_run_id text,
  user_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  assistant_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'extractor'
    CHECK (source IN ('manual', 'agent', 'extractor', 'system')),
  rationale text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'applied')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS story_subjective_proposals_holder_idx
  ON story_subjective_proposals(project_id, session_id, holder_entity_id, kind, state_key);

CREATE INDEX IF NOT EXISTS story_subjective_proposals_holder_target_idx
  ON story_subjective_proposals(project_id, session_id, holder_entity_id, target_entity_id);

CREATE INDEX IF NOT EXISTS story_subjective_proposals_status_idx
  ON story_subjective_proposals(project_id, session_id, status, created_at ASC);

CREATE OR REPLACE FUNCTION validate_story_subjective_states_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM story_entities
    WHERE story_entities.id = NEW.holder_entity_id
      AND story_entities.project_id = NEW.project_id
      AND story_entities.status <> 'deleted'
  )
  THEN
    RAISE EXCEPTION 'story_subjective_states.holder_entity_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.target_entity_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM story_entities
      WHERE story_entities.id = NEW.target_entity_id
        AND story_entities.project_id = NEW.project_id
        AND story_entities.status <> 'deleted'
    )
  THEN
    RAISE EXCEPTION 'story_subjective_states.target_entity_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.source_message_id
        AND messages.project_id = NEW.project_id
        AND messages.session_id = NEW.session_id
    )
  THEN
    RAISE EXCEPTION 'story_subjective_states.source_message_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_subjective_states_validate_scope_insert
  ON story_subjective_states;
DROP TRIGGER IF EXISTS story_subjective_states_validate_scope_update
  ON story_subjective_states;

CREATE TRIGGER story_subjective_states_validate_scope_insert
BEFORE INSERT ON story_subjective_states
FOR EACH ROW EXECUTE FUNCTION validate_story_subjective_states_scope();

CREATE TRIGGER story_subjective_states_validate_scope_update
BEFORE UPDATE OF
  project_id,
  session_id,
  holder_entity_id,
  target_entity_id,
  source_message_id
ON story_subjective_states
FOR EACH ROW EXECUTE FUNCTION validate_story_subjective_states_scope();

CREATE OR REPLACE FUNCTION validate_story_subjective_proposals_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM story_entities
    WHERE story_entities.id = NEW.holder_entity_id
      AND story_entities.project_id = NEW.project_id
      AND story_entities.status <> 'deleted'
  )
  THEN
    RAISE EXCEPTION 'story_subjective_proposals.holder_entity_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.target_entity_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM story_entities
      WHERE story_entities.id = NEW.target_entity_id
        AND story_entities.project_id = NEW.project_id
        AND story_entities.status <> 'deleted'
    )
  THEN
    RAISE EXCEPTION 'story_subjective_proposals.target_entity_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.source_message_id
        AND messages.project_id = NEW.project_id
        AND messages.session_id = NEW.session_id
    )
  THEN
    RAISE EXCEPTION 'story_subjective_proposals.source_message_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.user_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.user_message_id
        AND messages.project_id = NEW.project_id
        AND messages.session_id = NEW.session_id
    )
  THEN
    RAISE EXCEPTION 'story_subjective_proposals.user_message_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.assistant_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.assistant_message_id
        AND messages.project_id = NEW.project_id
        AND messages.session_id = NEW.session_id
    )
  THEN
    RAISE EXCEPTION 'story_subjective_proposals.assistant_message_id project mismatch'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_subjective_proposals_validate_scope_insert
  ON story_subjective_proposals;
DROP TRIGGER IF EXISTS story_subjective_proposals_validate_scope_update
  ON story_subjective_proposals;

CREATE TRIGGER story_subjective_proposals_validate_scope_insert
BEFORE INSERT ON story_subjective_proposals
FOR EACH ROW EXECUTE FUNCTION validate_story_subjective_proposals_scope();

CREATE TRIGGER story_subjective_proposals_validate_scope_update
BEFORE UPDATE OF
  project_id,
  session_id,
  holder_entity_id,
  target_entity_id,
  source_message_id,
  user_message_id,
  assistant_message_id
ON story_subjective_proposals
FOR EACH ROW EXECUTE FUNCTION validate_story_subjective_proposals_scope();
