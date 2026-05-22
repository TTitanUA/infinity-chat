PRAGMA foreign_keys = ON;

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('mock', 'openai-compatible')),
  base_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE provider_models (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  provider_model_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  model_type TEXT NOT NULL CHECK (model_type IN ('chat', 'embedding', 'vision', 'reranker')),
  context_window INTEGER,
  supports_streaming INTEGER NOT NULL DEFAULT 0 CHECK (supports_streaming IN (0, 1)),
  supports_vision INTEGER NOT NULL DEFAULT 0 CHECK (supports_vision IN (0, 1)),
  supports_embeddings INTEGER NOT NULL DEFAULT 0 CHECK (supports_embeddings IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (provider_id, provider_model_id)
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('chat', 'interactive-story', 'roleplay')),
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'ru',
  nsfw INTEGER NOT NULL DEFAULT 0 CHECK (nsfw IN (0, 1)),
  tags_json TEXT NOT NULL DEFAULT '[]',
  provider_id TEXT REFERENCES providers(id) ON DELETE SET NULL,
  chat_model_id TEXT REFERENCES provider_models(id) ON DELETE SET NULL,
  embedding_model_id TEXT REFERENCES provider_models(id) ON DELETE SET NULL,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_opened_at TEXT
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_message_at TEXT,
  UNIQUE (id, project_id)
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  order_index INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  status TEXT NOT NULL DEFAULT 'complete' CHECK (status IN ('pending', 'streaming', 'complete', 'error')),
  content TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  token_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (session_id, order_index),
  FOREIGN KEY (session_id, project_id) REFERENCES sessions(id, project_id) ON DELETE CASCADE
);

CREATE TABLE files (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'parsing', 'chunking', 'embedding', 'indexed', 'error')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE background_jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  scope_type TEXT NOT NULL DEFAULT 'app' CHECK (scope_type IN ('app', 'project', 'session', 'file')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
  progress REAL NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 1),
  user_status TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  error_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  started_at TEXT,
  finished_at TEXT
);

CREATE TABLE memory_items (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'project', 'session', 'file')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('fact', 'preference', 'rule', 'note', 'project-state', 'session-state')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted')),
  priority INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'message', 'file', 'summary')),
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  source_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  confidence REAL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE memory_events (
  id TEXT PRIMARY KEY,
  memory_item_id TEXT REFERENCES memory_items(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE memory_candidates (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'project', 'session', 'file')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('fact', 'preference', 'rule', 'note', 'project-state', 'session-state')),
  content TEXT NOT NULL,
  confidence REAL,
  source_type TEXT NOT NULL DEFAULT 'message' CHECK (source_type IN ('message', 'file', 'summary')),
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  source_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'edited')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE summaries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('session', 'range', 'project')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stale', 'archived')),
  content TEXT NOT NULL,
  range_start_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  range_end_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_provider_models_provider_id ON provider_models(provider_id);
CREATE INDEX idx_projects_updated_at ON projects(updated_at DESC);
CREATE INDEX idx_projects_last_opened_at ON projects(last_opened_at DESC);
CREATE INDEX idx_sessions_project_id ON sessions(project_id);
CREATE INDEX idx_sessions_last_message_at ON sessions(project_id, last_message_at DESC);
CREATE INDEX idx_messages_session_order ON messages(session_id, order_index);
CREATE INDEX idx_messages_project_created ON messages(project_id, created_at DESC);
CREATE INDEX idx_files_project_status ON files(project_id, status);
CREATE INDEX idx_background_jobs_status ON background_jobs(status, created_at);
CREATE INDEX idx_background_jobs_scope ON background_jobs(scope_type, project_id, session_id, file_id);
CREATE INDEX idx_memory_items_scope_status ON memory_items(scope_type, project_id, session_id, status);
CREATE INDEX idx_memory_items_pinned ON memory_items(pinned, status);
CREATE INDEX idx_memory_events_item_created ON memory_events(memory_item_id, created_at);
CREATE INDEX idx_memory_candidates_status ON memory_candidates(status, created_at);
CREATE INDEX idx_summaries_project_session ON summaries(project_id, session_id, status);

CREATE TRIGGER files_validate_project_scope_insert
BEFORE INSERT ON files
BEGIN
  SELECT RAISE(ABORT, 'files.session_id project mismatch')
  WHERE new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );
END;

CREATE TRIGGER files_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id ON files
BEGIN
  SELECT RAISE(ABORT, 'files.session_id project mismatch')
  WHERE new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );
END;

CREATE TRIGGER background_jobs_validate_project_scope_insert
BEFORE INSERT ON background_jobs
BEGIN
  SELECT RAISE(ABORT, 'background_jobs.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'background_jobs.file_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = new.file_id
        AND files.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'background_jobs.scoped refs project mismatch')
  WHERE new.session_id IS NOT NULL
    AND new.file_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM sessions
      JOIN files ON files.id = new.file_id
      WHERE sessions.id = new.session_id
        AND sessions.project_id <> files.project_id
    );
END;

CREATE TRIGGER background_jobs_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, file_id ON background_jobs
BEGIN
  SELECT RAISE(ABORT, 'background_jobs.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'background_jobs.file_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = new.file_id
        AND files.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'background_jobs.scoped refs project mismatch')
  WHERE new.session_id IS NOT NULL
    AND new.file_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM sessions
      JOIN files ON files.id = new.file_id
      WHERE sessions.id = new.session_id
        AND sessions.project_id <> files.project_id
    );
END;

CREATE TRIGGER memory_items_validate_project_scope_insert
BEFORE INSERT ON memory_items
BEGIN
  SELECT RAISE(ABORT, 'memory_items.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_items.source_message_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.source_message_id
        AND messages.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_items.source_file_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = new.source_file_id
        AND files.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_items.scoped refs project mismatch')
  WHERE (
      new.session_id IS NOT NULL
      AND new.source_message_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN messages ON messages.id = new.source_message_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> messages.project_id
      )
    )
    OR (
      new.session_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN files ON files.id = new.source_file_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> files.project_id
      )
    )
    OR (
      new.source_message_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM messages
        JOIN files ON files.id = new.source_file_id
        WHERE messages.id = new.source_message_id
          AND messages.project_id <> files.project_id
      )
    );
END;

CREATE TRIGGER memory_items_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, source_message_id, source_file_id ON memory_items
BEGIN
  SELECT RAISE(ABORT, 'memory_items.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_items.source_message_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.source_message_id
        AND messages.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_items.source_file_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = new.source_file_id
        AND files.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_items.scoped refs project mismatch')
  WHERE (
      new.session_id IS NOT NULL
      AND new.source_message_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN messages ON messages.id = new.source_message_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> messages.project_id
      )
    )
    OR (
      new.session_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN files ON files.id = new.source_file_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> files.project_id
      )
    )
    OR (
      new.source_message_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM messages
        JOIN files ON files.id = new.source_file_id
        WHERE messages.id = new.source_message_id
          AND messages.project_id <> files.project_id
      )
    );
END;

CREATE TRIGGER memory_events_validate_project_scope_insert
BEFORE INSERT ON memory_events
BEGIN
  SELECT RAISE(ABORT, 'memory_events.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_events.memory_item_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.memory_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM memory_items
      WHERE memory_items.id = new.memory_item_id
        AND (
          (
            memory_items.project_id IS NOT NULL
            AND memory_items.project_id <> new.project_id
          )
          OR (
            memory_items.session_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM sessions
              WHERE sessions.id = memory_items.session_id
                AND sessions.project_id = new.project_id
            )
          )
          OR (
            memory_items.source_message_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM messages
              WHERE messages.id = memory_items.source_message_id
                AND messages.project_id = new.project_id
            )
          )
          OR (
            memory_items.source_file_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM files
              WHERE files.id = memory_items.source_file_id
                AND files.project_id = new.project_id
            )
          )
        )
    );

  SELECT RAISE(ABORT, 'memory_events.scoped refs project mismatch')
  WHERE new.session_id IS NOT NULL
    AND new.memory_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM sessions AS event_sessions
      JOIN memory_items ON memory_items.id = new.memory_item_id
      WHERE event_sessions.id = new.session_id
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
    );
END;

CREATE TRIGGER memory_events_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, memory_item_id ON memory_events
BEGIN
  SELECT RAISE(ABORT, 'memory_events.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_events.memory_item_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.memory_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM memory_items
      WHERE memory_items.id = new.memory_item_id
        AND (
          (
            memory_items.project_id IS NOT NULL
            AND memory_items.project_id <> new.project_id
          )
          OR (
            memory_items.session_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM sessions
              WHERE sessions.id = memory_items.session_id
                AND sessions.project_id = new.project_id
            )
          )
          OR (
            memory_items.source_message_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM messages
              WHERE messages.id = memory_items.source_message_id
                AND messages.project_id = new.project_id
            )
          )
          OR (
            memory_items.source_file_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM files
              WHERE files.id = memory_items.source_file_id
                AND files.project_id = new.project_id
            )
          )
        )
    );

  SELECT RAISE(ABORT, 'memory_events.scoped refs project mismatch')
  WHERE new.session_id IS NOT NULL
    AND new.memory_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM sessions AS event_sessions
      JOIN memory_items ON memory_items.id = new.memory_item_id
      WHERE event_sessions.id = new.session_id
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
    );
END;

CREATE TRIGGER memory_candidates_validate_project_scope_insert
BEFORE INSERT ON memory_candidates
BEGIN
  SELECT RAISE(ABORT, 'memory_candidates.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_candidates.source_message_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.source_message_id
        AND messages.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_candidates.source_file_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = new.source_file_id
        AND files.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_candidates.scoped refs project mismatch')
  WHERE (
      new.session_id IS NOT NULL
      AND new.source_message_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN messages ON messages.id = new.source_message_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> messages.project_id
      )
    )
    OR (
      new.session_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN files ON files.id = new.source_file_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> files.project_id
      )
    )
    OR (
      new.source_message_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM messages
        JOIN files ON files.id = new.source_file_id
        WHERE messages.id = new.source_message_id
          AND messages.project_id <> files.project_id
      )
    );
END;

CREATE TRIGGER memory_candidates_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, source_message_id, source_file_id ON memory_candidates
BEGIN
  SELECT RAISE(ABORT, 'memory_candidates.session_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_candidates.source_message_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.source_message_id
        AND messages.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_candidates.source_file_id project mismatch')
  WHERE new.project_id IS NOT NULL
    AND new.source_file_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = new.source_file_id
        AND files.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'memory_candidates.scoped refs project mismatch')
  WHERE (
      new.session_id IS NOT NULL
      AND new.source_message_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN messages ON messages.id = new.source_message_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> messages.project_id
      )
    )
    OR (
      new.session_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM sessions
        JOIN files ON files.id = new.source_file_id
        WHERE sessions.id = new.session_id
          AND sessions.project_id <> files.project_id
      )
    )
    OR (
      new.source_message_id IS NOT NULL
      AND new.source_file_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM messages
        JOIN files ON files.id = new.source_file_id
        WHERE messages.id = new.source_message_id
          AND messages.project_id <> files.project_id
      )
    );
END;

CREATE TRIGGER summaries_validate_project_scope_insert
BEFORE INSERT ON summaries
BEGIN
  SELECT RAISE(ABORT, 'summaries.session_id project mismatch')
  WHERE new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'summaries.range_start_message_id project mismatch')
  WHERE new.range_start_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.range_start_message_id
        AND messages.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'summaries.range_end_message_id project mismatch')
  WHERE new.range_end_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.range_end_message_id
        AND messages.project_id = new.project_id
    );
END;

CREATE TRIGGER summaries_validate_project_scope_update
BEFORE UPDATE OF project_id, session_id, range_start_message_id, range_end_message_id ON summaries
BEGIN
  SELECT RAISE(ABORT, 'summaries.session_id project mismatch')
  WHERE new.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = new.session_id
        AND sessions.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'summaries.range_start_message_id project mismatch')
  WHERE new.range_start_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.range_start_message_id
        AND messages.project_id = new.project_id
    );

  SELECT RAISE(ABORT, 'summaries.range_end_message_id project mismatch')
  WHERE new.range_end_message_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = new.range_end_message_id
        AND messages.project_id = new.project_id
    );
END;

CREATE VIRTUAL TABLE messages_fts USING fts5(
  message_id UNINDEXED,
  project_id UNINDEXED,
  session_id UNINDEXED,
  role UNINDEXED,
  content,
  tokenize = 'unicode61'
);

CREATE TRIGGER messages_fts_after_insert
AFTER INSERT ON messages
BEGIN
  INSERT INTO messages_fts (rowid, message_id, project_id, session_id, role, content)
  VALUES (new.rowid, new.id, new.project_id, new.session_id, new.role, new.content);
END;

CREATE TRIGGER messages_fts_after_update
AFTER UPDATE ON messages
BEGIN
  DELETE FROM messages_fts WHERE rowid = old.rowid;
  INSERT INTO messages_fts (rowid, message_id, project_id, session_id, role, content)
  VALUES (new.rowid, new.id, new.project_id, new.session_id, new.role, new.content);
END;

CREATE TRIGGER messages_fts_after_delete
AFTER DELETE ON messages
BEGIN
  DELETE FROM messages_fts WHERE rowid = old.rowid;
END;
