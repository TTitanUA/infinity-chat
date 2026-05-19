CREATE TABLE app_settings (
  key text PRIMARY KEY,
  value_json jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE providers (
  id text PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('mock', 'openai-compatible')),
  base_url text,
  enabled boolean NOT NULL DEFAULT true,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE provider_models (
  id text PRIMARY KEY,
  provider_id text NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  name text NOT NULL,
  model_type text NOT NULL CHECK (model_type IN ('chat', 'embedding', 'vision')),
  context_window integer,
  supports_streaming boolean NOT NULL DEFAULT false,
  supports_vision boolean NOT NULL DEFAULT false,
  supports_embeddings boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, name)
);

CREATE TABLE projects (
  id text PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('chat', 'interactive-story', 'roleplay')),
  title text NOT NULL,
  language text NOT NULL DEFAULT 'ru',
  nsfw boolean NOT NULL DEFAULT false,
  tags_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  provider_id text REFERENCES providers(id) ON DELETE SET NULL,
  chat_model_id text REFERENCES provider_models(id) ON DELETE SET NULL,
  embedding_model_id text REFERENCES provider_models(id) ON DELETE SET NULL,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_opened_at timestamptz
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  UNIQUE (id, project_id)
);

CREATE TABLE messages (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  order_index integer NOT NULL,
  role text NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  status text NOT NULL DEFAULT 'complete' CHECK (status IN ('pending', 'streaming', 'complete', 'error')),
  content text NOT NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  token_count integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, content)) STORED,
  UNIQUE (session_id, order_index),
  FOREIGN KEY (session_id, project_id) REFERENCES sessions(id, project_id) ON DELETE CASCADE
);

CREATE TABLE files (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE SET NULL,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  file_path text NOT NULL,
  sha256 text NOT NULL,
  size_bytes integer NOT NULL,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'parsing', 'chunking', 'embedding', 'indexed', 'error')),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE background_jobs (
  id text PRIMARY KEY,
  type text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  scope_type text NOT NULL DEFAULT 'app' CHECK (scope_type IN ('app', 'project', 'session', 'file')),
  project_id text REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE CASCADE,
  file_id text REFERENCES files(id) ON DELETE CASCADE,
  progress real NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 1),
  user_status text NOT NULL,
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE TABLE memory_items (
  id text PRIMARY KEY,
  scope_type text NOT NULL CHECK (scope_type IN ('user', 'project', 'session', 'file')),
  project_id text REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('fact', 'preference', 'rule', 'note', 'project-state', 'session-state')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted')),
  priority integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'message', 'file', 'summary')),
  source_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  source_file_id text REFERENCES files(id) ON DELETE SET NULL,
  pinned boolean NOT NULL DEFAULT false,
  confidence real,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memory_events (
  id text PRIMARY KEY,
  memory_item_id text REFERENCES memory_items(id) ON DELETE SET NULL,
  project_id text REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memory_candidates (
  id text PRIMARY KEY,
  scope_type text NOT NULL CHECK (scope_type IN ('user', 'project', 'session', 'file')),
  project_id text REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('fact', 'preference', 'rule', 'note', 'project-state', 'session-state')),
  content text NOT NULL,
  confidence real,
  source_type text NOT NULL DEFAULT 'message' CHECK (source_type IN ('message', 'file', 'summary')),
  source_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  source_file_id text REFERENCES files(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'edited')),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE summaries (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('session', 'range', 'project')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stale', 'archived')),
  content text NOT NULL,
  range_start_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  range_end_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_provider_models_provider_id ON provider_models(provider_id);
CREATE INDEX idx_projects_updated_at ON projects(updated_at DESC);
CREATE INDEX idx_projects_last_opened_at ON projects(last_opened_at DESC);
CREATE INDEX idx_sessions_project_id ON sessions(project_id);
CREATE INDEX idx_sessions_last_message_at ON sessions(project_id, last_message_at DESC);
CREATE INDEX idx_messages_session_order ON messages(session_id, order_index);
CREATE INDEX idx_messages_project_created ON messages(project_id, created_at DESC);
CREATE INDEX idx_messages_search_vector ON messages USING gin(search_vector);
CREATE INDEX idx_files_project_status ON files(project_id, status);
CREATE INDEX idx_background_jobs_status ON background_jobs(status, created_at);
CREATE INDEX idx_background_jobs_scope ON background_jobs(scope_type, project_id, session_id, file_id);
CREATE INDEX idx_memory_items_scope_status ON memory_items(scope_type, project_id, session_id, status);
CREATE INDEX idx_memory_items_pinned ON memory_items(pinned, status);
CREATE INDEX idx_memory_events_item_created ON memory_events(memory_item_id, created_at);
CREATE INDEX idx_memory_candidates_status ON memory_candidates(status, created_at);
CREATE INDEX idx_summaries_project_session ON summaries(project_id, session_id, status);

CREATE FUNCTION validate_files_project_scope()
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
    RAISE EXCEPTION 'files.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER files_validate_project_scope_insert
BEFORE INSERT ON files
FOR EACH ROW EXECUTE FUNCTION validate_files_project_scope();

CREATE TRIGGER files_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id ON files
FOR EACH ROW EXECUTE FUNCTION validate_files_project_scope();

CREATE FUNCTION validate_background_jobs_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.project_id IS NOT NULL
    AND NEW.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'background_jobs.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL
    AND NEW.file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = NEW.file_id
        AND files.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'background_jobs.file_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.session_id IS NOT NULL
    AND NEW.file_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM sessions
      JOIN files ON files.id = NEW.file_id
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id <> files.project_id
    )
  THEN
    RAISE EXCEPTION 'background_jobs.scoped refs project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER background_jobs_validate_project_scope_insert
BEFORE INSERT ON background_jobs
FOR EACH ROW EXECUTE FUNCTION validate_background_jobs_project_scope();

CREATE TRIGGER background_jobs_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, file_id ON background_jobs
FOR EACH ROW EXECUTE FUNCTION validate_background_jobs_project_scope();

CREATE FUNCTION validate_memory_items_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.project_id IS NOT NULL
    AND NEW.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_items.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL
    AND NEW.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.source_message_id
        AND messages.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_items.source_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL
    AND NEW.source_file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = NEW.source_file_id
        AND files.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_items.source_file_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF (
      NEW.session_id IS NOT NULL
      AND NEW.source_message_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN messages ON messages.id = NEW.source_message_id
        WHERE sessions.id = NEW.session_id
          AND sessions.project_id <> messages.project_id
      )
    )
    OR (
      NEW.session_id IS NOT NULL
      AND NEW.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN files ON files.id = NEW.source_file_id
        WHERE sessions.id = NEW.session_id
          AND sessions.project_id <> files.project_id
      )
    )
    OR (
      NEW.source_message_id IS NOT NULL
      AND NEW.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM messages
        JOIN files ON files.id = NEW.source_file_id
        WHERE messages.id = NEW.source_message_id
          AND messages.project_id <> files.project_id
      )
    )
  THEN
    RAISE EXCEPTION 'memory_items.scoped refs project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER memory_items_validate_project_scope_insert
BEFORE INSERT ON memory_items
FOR EACH ROW EXECUTE FUNCTION validate_memory_items_project_scope();

CREATE TRIGGER memory_items_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, source_message_id, source_file_id ON memory_items
FOR EACH ROW EXECUTE FUNCTION validate_memory_items_project_scope();

CREATE FUNCTION validate_memory_events_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.project_id IS NOT NULL
    AND NEW.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_events.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL
    AND NEW.memory_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM memory_items
      WHERE memory_items.id = NEW.memory_item_id
        AND (
          (
            memory_items.project_id IS NOT NULL
            AND memory_items.project_id <> NEW.project_id
          )
          OR (
            memory_items.session_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM sessions
              WHERE sessions.id = memory_items.session_id
                AND sessions.project_id = NEW.project_id
            )
          )
          OR (
            memory_items.source_message_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM messages
              WHERE messages.id = memory_items.source_message_id
                AND messages.project_id = NEW.project_id
            )
          )
          OR (
            memory_items.source_file_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM files
              WHERE files.id = memory_items.source_file_id
                AND files.project_id = NEW.project_id
            )
          )
        )
    )
  THEN
    RAISE EXCEPTION 'memory_events.memory_item_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.session_id IS NOT NULL
    AND NEW.memory_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM sessions AS event_sessions
      JOIN memory_items ON memory_items.id = NEW.memory_item_id
      WHERE event_sessions.id = NEW.session_id
        AND (
          (
            memory_items.project_id IS NOT NULL
            AND memory_items.project_id <> event_sessions.project_id
          )
          OR (
            memory_items.session_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM sessions AS memory_sessions
              WHERE memory_sessions.id = memory_items.session_id
                AND memory_sessions.project_id <> event_sessions.project_id
            )
          )
          OR (
            memory_items.source_message_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM messages
              WHERE messages.id = memory_items.source_message_id
                AND messages.project_id <> event_sessions.project_id
            )
          )
          OR (
            memory_items.source_file_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM files
              WHERE files.id = memory_items.source_file_id
                AND files.project_id <> event_sessions.project_id
            )
          )
        )
    )
  THEN
    RAISE EXCEPTION 'memory_events.scoped refs project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER memory_events_validate_project_scope_insert
BEFORE INSERT ON memory_events
FOR EACH ROW EXECUTE FUNCTION validate_memory_events_project_scope();

CREATE TRIGGER memory_events_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, memory_item_id ON memory_events
FOR EACH ROW EXECUTE FUNCTION validate_memory_events_project_scope();

CREATE FUNCTION validate_memory_candidates_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.project_id IS NOT NULL
    AND NEW.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_candidates.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL
    AND NEW.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.source_message_id
        AND messages.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_candidates.source_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL
    AND NEW.source_file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = NEW.source_file_id
        AND files.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'memory_candidates.source_file_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF (
      NEW.session_id IS NOT NULL
      AND NEW.source_message_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN messages ON messages.id = NEW.source_message_id
        WHERE sessions.id = NEW.session_id
          AND sessions.project_id <> messages.project_id
      )
    )
    OR (
      NEW.session_id IS NOT NULL
      AND NEW.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN files ON files.id = NEW.source_file_id
        WHERE sessions.id = NEW.session_id
          AND sessions.project_id <> files.project_id
      )
    )
    OR (
      NEW.source_message_id IS NOT NULL
      AND NEW.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM messages
        JOIN files ON files.id = NEW.source_file_id
        WHERE messages.id = NEW.source_message_id
          AND messages.project_id <> files.project_id
      )
    )
  THEN
    RAISE EXCEPTION 'memory_candidates.scoped refs project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER memory_candidates_validate_project_scope_insert
BEFORE INSERT ON memory_candidates
FOR EACH ROW EXECUTE FUNCTION validate_memory_candidates_project_scope();

CREATE TRIGGER memory_candidates_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, source_message_id, source_file_id ON memory_candidates
FOR EACH ROW EXECUTE FUNCTION validate_memory_candidates_project_scope();

CREATE FUNCTION validate_summaries_project_scope()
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
    RAISE EXCEPTION 'summaries.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.range_start_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.range_start_message_id
        AND messages.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'summaries.range_start_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.range_end_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = NEW.range_end_message_id
        AND messages.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'summaries.range_end_message_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER summaries_validate_project_scope_insert
BEFORE INSERT ON summaries
FOR EACH ROW EXECUTE FUNCTION validate_summaries_project_scope();

CREATE TRIGGER summaries_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, range_start_message_id, range_end_message_id ON summaries
FOR EACH ROW EXECUTE FUNCTION validate_summaries_project_scope();
