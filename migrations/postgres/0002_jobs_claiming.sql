ALTER TABLE background_jobs
ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS run_after timestamptz NOT NULL DEFAULT now(),
ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 3,
ADD COLUMN IF NOT EXISTS locked_by text,
ADD COLUMN IF NOT EXISTS locked_at timestamptz,
ADD COLUMN IF NOT EXISTS result_json jsonb;

CREATE INDEX IF NOT EXISTS idx_background_jobs_claim
ON background_jobs (status, run_after, priority DESC, created_at)
WHERE status = 'queued';
