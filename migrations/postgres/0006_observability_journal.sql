CREATE TABLE app_journal_entries (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  level text NOT NULL CHECK (level IN ('trace', 'debug', 'info', 'warn', 'error')),
  source text NOT NULL CHECK (
    source IN (
      'main',
      'preload',
      'renderer',
      'ipc',
      'job',
      'provider',
      'file-vault',
      'qdrant',
      'db'
    )
  ),
  area text NOT NULL,
  event text NOT NULL,
  message text NOT NULL,
  project_id text NULL REFERENCES projects(id) ON DELETE SET NULL,
  session_id text NULL REFERENCES sessions(id) ON DELETE SET NULL,
  file_id text NULL REFERENCES files(id) ON DELETE SET NULL,
  job_id text NULL REFERENCES background_jobs(id) ON DELETE SET NULL,
  provider_id text NULL REFERENCES providers(id) ON DELETE SET NULL,
  run_id text NULL,
  correlation_id text NULL,
  duration_ms integer NULL CHECK (duration_ms IS NULL OR duration_ms >= 0),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload_json jsonb NULL,
  error_json jsonb NULL
);

CREATE INDEX app_journal_entries_created_at_idx ON app_journal_entries (created_at DESC);
CREATE INDEX app_journal_entries_level_created_at_idx
ON app_journal_entries (level, created_at DESC);
CREATE INDEX app_journal_entries_area_created_at_idx
ON app_journal_entries (area, created_at DESC);
CREATE INDEX app_journal_entries_project_created_at_idx
ON app_journal_entries (project_id, created_at DESC);
CREATE INDEX app_journal_entries_session_created_at_idx
ON app_journal_entries (session_id, created_at DESC);
CREATE INDEX app_journal_entries_run_created_at_idx
ON app_journal_entries (run_id, created_at ASC);
