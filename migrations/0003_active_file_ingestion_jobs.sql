CREATE UNIQUE INDEX IF NOT EXISTS idx_background_jobs_active_file_ingestion
ON background_jobs(file_id, type)
WHERE file_id IS NOT NULL
  AND type = 'file.ingestion'
  AND status IN ('queued', 'running');
