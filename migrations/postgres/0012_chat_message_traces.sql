CREATE TABLE IF NOT EXISTS chat_message_traces (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  assistant_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  graph_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_message_traces_assistant_message_id_idx
  ON chat_message_traces(assistant_message_id);

CREATE INDEX IF NOT EXISTS chat_message_traces_run_id_idx
  ON chat_message_traces(run_id);
