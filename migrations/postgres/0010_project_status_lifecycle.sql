ALTER TABLE projects
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'));

CREATE INDEX idx_projects_status_updated_at ON projects(status, updated_at DESC);
