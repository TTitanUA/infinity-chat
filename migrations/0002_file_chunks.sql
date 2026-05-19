PRAGMA foreign_keys = ON;

CREATE TABLE file_chunks (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  token_estimate INTEGER NOT NULL,
  char_start INTEGER NOT NULL,
  char_end INTEGER NOT NULL,
  embedding_status TEXT NOT NULL DEFAULT 'pending' CHECK (embedding_status IN ('pending', 'embedded', 'error')),
  vector_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX idx_file_chunks_file_index ON file_chunks(file_id, chunk_index);
CREATE INDEX idx_file_chunks_project ON file_chunks(project_id, file_id);
CREATE INDEX idx_file_chunks_embedding_status ON file_chunks(embedding_status, updated_at);

CREATE VIRTUAL TABLE file_chunks_fts USING fts5(
  chunk_id UNINDEXED,
  file_id UNINDEXED,
  project_id UNINDEXED,
  session_id UNINDEXED,
  content,
  tokenize = 'unicode61'
);

CREATE TRIGGER file_chunks_fts_after_insert
AFTER INSERT ON file_chunks
BEGIN
  INSERT INTO file_chunks_fts (rowid, chunk_id, file_id, project_id, session_id, content)
  VALUES (new.rowid, new.id, new.file_id, new.project_id, new.session_id, new.content);
END;

CREATE TRIGGER file_chunks_fts_after_update
AFTER UPDATE ON file_chunks
BEGIN
  DELETE FROM file_chunks_fts WHERE rowid = old.rowid;
  INSERT INTO file_chunks_fts (rowid, chunk_id, file_id, project_id, session_id, content)
  VALUES (new.rowid, new.id, new.file_id, new.project_id, new.session_id, new.content);
END;

CREATE TRIGGER file_chunks_fts_after_delete
AFTER DELETE ON file_chunks
BEGIN
  DELETE FROM file_chunks_fts WHERE rowid = old.rowid;
END;
