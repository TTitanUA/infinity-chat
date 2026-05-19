CREATE OR REPLACE FUNCTION validate_file_chunks_project_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM files
    WHERE files.id = NEW.file_id
      AND files.project_id = NEW.project_id
  )
  THEN
    RAISE EXCEPTION 'file_chunks.file_id project mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = NEW.session_id
        AND sessions.project_id = NEW.project_id
    )
  THEN
    RAISE EXCEPTION 'file_chunks.session_id project mismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS file_chunks_validate_project_scope_insert ON file_chunks;
DROP TRIGGER IF EXISTS file_chunks_validate_project_scope_update ON file_chunks;

CREATE TRIGGER file_chunks_validate_project_scope_insert
BEFORE INSERT ON file_chunks
FOR EACH ROW EXECUTE FUNCTION validate_file_chunks_project_scope();

CREATE TRIGGER file_chunks_validate_project_scope_update
BEFORE UPDATE OF file_id, project_id, session_id ON file_chunks
FOR EACH ROW EXECUTE FUNCTION validate_file_chunks_project_scope();
