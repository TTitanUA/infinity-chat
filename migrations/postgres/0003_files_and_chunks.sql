ALTER TABLE files
ADD COLUMN IF NOT EXISTS storage_key text,
ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'unknown'
  CHECK (kind IN ('unknown', 'rag-text', 'image-attachment'));

CREATE TABLE IF NOT EXISTS file_chunks (
  id text PRIMARY KEY,
  file_id text NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE SET NULL,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  token_estimate integer NOT NULL,
  char_start integer NOT NULL,
  char_end integer NOT NULL,
  embedding_status text NOT NULL DEFAULT 'pending'
    CHECK (embedding_status IN ('pending', 'embedded', 'error')),
  vector_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_file_chunks_file_index ON file_chunks(file_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_file_chunks_project ON file_chunks(project_id, file_id);
CREATE INDEX IF NOT EXISTS idx_file_chunks_search ON file_chunks USING gin(search_vector);
