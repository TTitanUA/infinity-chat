CREATE TABLE IF NOT EXISTS story_state_snapshots (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  source_message_id text REFERENCES messages(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  state_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, revision),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS story_state_snapshots_source_message_id_idx
  ON story_state_snapshots(source_message_id)
  WHERE source_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS story_state_snapshots_session_revision_idx
  ON story_state_snapshots(session_id, revision DESC);

CREATE TABLE IF NOT EXISTS story_state_deltas (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  user_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  assistant_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  base_snapshot_id text REFERENCES story_state_snapshots(id) ON DELETE SET NULL,
  resulting_snapshot_id text NOT NULL REFERENCES story_state_snapshots(id) ON DELETE CASCADE,
  delta_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS story_state_deltas_assistant_message_id_idx
  ON story_state_deltas(assistant_message_id);

CREATE INDEX IF NOT EXISTS story_state_deltas_session_created_idx
  ON story_state_deltas(session_id, created_at ASC);

CREATE OR REPLACE FUNCTION validate_story_state_snapshots_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.source_message_id
        AND messages.project_id = NEW.project_id
        AND messages.session_id = NEW.session_id
    )
  THEN
    RAISE EXCEPTION 'story_state_snapshots.source_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_state_snapshots_validate_project_scope_insert
  ON story_state_snapshots;
DROP TRIGGER IF EXISTS story_state_snapshots_validate_project_scope_update
  ON story_state_snapshots;

CREATE TRIGGER story_state_snapshots_validate_project_scope_insert
BEFORE INSERT ON story_state_snapshots
FOR EACH ROW EXECUTE FUNCTION validate_story_state_snapshots_project_scope();

CREATE TRIGGER story_state_snapshots_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, source_message_id ON story_state_snapshots
FOR EACH ROW EXECUTE FUNCTION validate_story_state_snapshots_project_scope();

CREATE OR REPLACE FUNCTION validate_story_state_deltas_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM messages
    WHERE messages.id = NEW.user_message_id
      AND messages.project_id = NEW.project_id
      AND messages.session_id = NEW.session_id
  )
  THEN
    RAISE EXCEPTION 'story_state_deltas.user_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM messages
    WHERE messages.id = NEW.assistant_message_id
      AND messages.project_id = NEW.project_id
      AND messages.session_id = NEW.session_id
  )
  THEN
    RAISE EXCEPTION 'story_state_deltas.assistant_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.base_snapshot_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM story_state_snapshots
      WHERE story_state_snapshots.id = NEW.base_snapshot_id
        AND story_state_snapshots.project_id = NEW.project_id
        AND story_state_snapshots.session_id = NEW.session_id
    )
  THEN
    RAISE EXCEPTION 'story_state_deltas.base_snapshot_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM story_state_snapshots
    WHERE story_state_snapshots.id = NEW.resulting_snapshot_id
      AND story_state_snapshots.project_id = NEW.project_id
      AND story_state_snapshots.session_id = NEW.session_id
  )
  THEN
    RAISE EXCEPTION 'story_state_deltas.resulting_snapshot_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_state_deltas_validate_project_scope_insert
  ON story_state_deltas;
DROP TRIGGER IF EXISTS story_state_deltas_validate_project_scope_update
  ON story_state_deltas;

CREATE TRIGGER story_state_deltas_validate_project_scope_insert
BEFORE INSERT ON story_state_deltas
FOR EACH ROW EXECUTE FUNCTION validate_story_state_deltas_project_scope();

CREATE TRIGGER story_state_deltas_validate_project_scope_update
BEFORE UPDATE OF
  project_id,
  session_id,
  user_message_id,
  assistant_message_id,
  base_snapshot_id,
  resulting_snapshot_id
ON story_state_deltas
FOR EACH ROW EXECUTE FUNCTION validate_story_state_deltas_project_scope();
